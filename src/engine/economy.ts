/** Climate, farming, extraction, crafts, markets, demography, disease, ecology. */
import { clamp, exp, fbm, log, noise, pow, sqrt } from './dmath.ts';
import { B, D } from './planet.ts';
import { G, L, TX, VALUE } from './data.ts';
import type { Sim } from './sim.ts';
import type { Civ, Settlement } from './state.ts';

/** People one fully fertile cell feeds with first-generation farming. */
export const CELL_FEEDS = 150_000;
export const popOf = (s: Settlement) => s.kids + s.adults + s.elders;
export const need = (s: Settlement) => s.kids * 0.7 + s.adults + s.elders * 0.8;

export function globalClimate(S: Sim) {
  const st = S.st, y = st.year, sd = S.cfg.seed;
  // Slow natural swings, volcanic cooling, and warming that lags greenhouse gas by decades.
  const swing = 1.1 * noise(sd + 71, y / 310, 0.5, 0.5) + 0.5 * noise(sd + 72, y / 90, 0.5, 0.5);
  st.ash *= 0.62;
  const target = 3 * (log(st.co2 / 280) / 0.6931);
  st.ghg += (target - st.ghg) * 0.025;
  st.warm = swing + st.ghg - st.ash * 2.2;
  st.co2 += (280 - st.co2) * 0.0035;
  st.sea += (Math.max(0, st.ghg) * 0.22 - st.sea) * 0.006;
}

function weather(S: Sim, s: Settlement, c: Civ): number {
  const p = S.planet, i = s.cell, y = S.st.year, sd = S.cfg.seed;
  const x = p.pos[i * 3], v = p.pos[i * 3 + 1], z = p.pos[i * 3 + 2];
  const spell = fbm(sd + 61, x * 2 + y / 37, v * 2 - y / 53, z * 2, 2), year = noise(sd + 62, x * 3 + y * 0.83, v * 3, z * 3 + y * 0.61);
  const dry = p.rain[i] < 650 ? 1.35 : 0.85, buffer = (s.river ? 0.72 : 1) * (c.tech[TX.irrigation] ? 0.82 : 1) * (c.tech[TX.engineering] ? 0.88 : 1);
  const T = p.temp[i] + S.st.warm;
  const heat = -0.03 * Math.max(0, T - 27) * Math.max(0, S.st.warm) + (p.temp[i] < 9 ? 0.03 * S.st.warm : 0);
  const luck = S.gauss(1, s.id) * 0.03;
  return clamp(1 + (0.95 * spell + 0.45 * year + luck) * dry * buffer + heat - S.st.ash * 0.3, 0.28, 1.25);
}

/** Land in use, summed over a settlement's cells. */
export function landOf(S: Sim, s: Settlement) {
  const p = S.planet, st = S.st; let fert = 0, wood = 0, room = 0; const dep: number[] = [];
  for (const i of s.cells) {
    if (!p.land[i]) continue;
    fert += p.fert[i] * st.soil[i]; wood += st.wood[i]; room++;
    if (st.dep[i]) dep.push(st.dep[i]);
  }
  return { fert, wood: wood / Math.max(1, room), room, dep };
}

export function produce(S: Sim, s: Settlement, c: Civ) {
  const m = c.mul, A = s.adults, law = c.laws, land = landOf(S, s), pop = popOf(s);
  s.weather = weather(S, s, c);
  const strict = law[L.NATURE] === 2 ? 0.94 : law[L.NATURE] === 1 ? 0.985 : 1;
  const base = S.feeds * land.fert * m.yield * strict * (1 + 0.012 * s.infra) * (1 + S.give(s.id, 0)), K = Math.max(1, 1.6 * base * s.weather);
  const lp = 2.75 * m.farm * (law[L.LABOUR] === 0 ? 0.97 : law[L.LABOUR] === 2 ? 1.06 : 1), eat = need(s);

  // --- farm labour: enough hands for the need, a reserve, and exports when prices are high
  const larder = eat * 0.3, want = eat * (1.04 + 0.12 * clamp(s.price[0] - 1, 0, 2)) + clamp(larder - s.stock[0], 0, eat * 0.25) - Math.max(0, s.net[0]) * 0.6;
  const share = -(K / lp) * log(1 - clamp(want / K, 0, 0.955)) / Math.max(1, A);
  const cap = 1 - s.arms - s.learn - c.elite;
  s.farm = clamp(s.farm + (clamp(share, 0.01, 0.93) - s.farm) * 0.35, 0.008, cap * 0.985);
  const food = K * (1 - exp(-(s.farm * A * lp) / K));

  // --- everyone else follows prices
  const rest = Math.max(0, cap - s.farm), rel = (g: number) => s.price[g] / VALUE[g];
  const wd = 0.24 * (rel(1) + rel(2) + rel(3)) / 3 + 0.05 * rel(5) * (land.dep.length ? 1 : 0), wc = 0.62 * rel(4), wt = 0.1 + 0.025 * s.routes.length, W = wd + wc + wt;
  s.dig += (rest * wd / W - s.dig) * 0.3; s.craft += (rest * wc / W - s.craft) * 0.3; s.trade += (rest * wt / W - s.trade) * 0.3;
  const over = (s.farm + s.dig + s.craft + s.trade) / Math.max(1e-6, cap);
  if (over > 1) { s.dig /= over; s.craft /= over; s.trade /= over; s.farm /= over; }

  // --- extraction: labour goes to whatever pays best and exists here
  const has = (d: number) => land.dep.includes(d);
  const metal = (has(D.COPPER) && c.tech[TX.copper]) || (has(D.TIN) && c.tech[TX.bronze]) || (has(D.IRON) && c.tech[TX.iron]) ? 1 : 0;
  const coal = has(D.COAL) && c.tech[TX.steam] ? 1 : 0, oil = has(D.OIL) && c.tech[TX.engine] ? 1 : 0, green = c.tech[TX.renewables] ? 1 : 0;
  const lux = has(D.GOLD) && c.tech[TX.copper] ? 1 : has(D.SPICE) ? 0.9 : has(D.SALT) ? 0.35 : 0;
  const q = [0, 9 * land.wood, 1.5 * m.mine * (metal || 0.04), Math.max(3.5 * land.wood, 7 * m.mine * coal, 12 * m.mine * oil, green * 9 * m.energy), 0, 0.3 * m.mine * lux];
  const dug = [0, 0, 0, 0, 0, 0]; let Q = 0;
  for (const g of [1, 2, 3, 5]) { q[0] = q[g] * s.price[g]; q[g] = Math.max(0, q[g]); Q += q[0] * q[0]; }
  for (const g of [1, 2, 3, 5]) { const v = q[g] * s.price[g]; dug[g] = Q > 0 ? s.dig * A * (v * v / Q) * q[g] : 0; }

  // --- crafts need timber, metal and fuel
  const power = pow(m.energy, 0.38), skill = pow(m.craft, 0.8) * power * (c.short ? 1 - 0.12 * c.short : 1) * (law[L.LABOUR] === 2 ? 1.12 : law[L.LABOUR] === 1 ? 0.96 : 0.92) * (1 + 0.02 * s.infra) * (0.85 + 0.4 * s.school) * (1 + S.give(s.id, 1));
  const plan = s.craft * A * 1.1 * skill, nt = plan * 0.1, nm = plan * 0.05, nf = plan * 0.035 * power;
  const input = 0.4 + 0.2 * clamp(s.stock[1] / (nt + 1)) + 0.2 * clamp(s.stock[2] / (nm + 1)) + 0.2 * clamp(s.stock[3] / (nf + 1));
  const wares = plan * input;
  s.made = [food, dug[1], dug[2], dug[3], wares, dug[5] + wares * 0.012];

  // --- demand and prices
  const inc = clamp(s.wage, 0.6, 80), root = sqrt(inc), dem = [eat, pop * 0.06 * root + nt, pop * 0.012 * root + nm, pop * (0.06 * root + 0.012 * (m.energy - 1)) + nf, pop * 0.055 * pow(inc, 1.12), pop * (0.006 * inc + c.elite * 0.25)];
  for (let g = 0; g < 6; g++) {
    s.stock[g] += s.made[g];
    const avail = g === 0 ? s.stock[0] : s.stock[g] * 0.8, r = pow((dem[g] + 0.5) / (avail + 0.5), 0.6);
    s.price[g] += (VALUE[g] * clamp(r, 0.3, 6) - s.price[g]) * 0.5;
  }
  s.density = clamp(eat / Math.max(1, base * 0.93 + Math.max(0, s.net[0])), 0, 2);
  s.gdp = 0; s.used = dem; s.net = [0, 0, 0, 0, 0, 0];
}

/** Goods flow along routes from low to high price, taking ideas and germs with them. */
export function trade(S: Sim) {
  const st = S.st, weight = [2, 1.4, 1, 1.3, 0.5, 0.25];
  for (const r of st.routes) {
    if (!r.live) continue;
    const a = st.towns[r.a], b = st.towns[r.b]; r.flow *= 0.7;
    if (!a.alive || !b.alive) { r.live = false; continue; }
    if (r.sea && st.game && (st.game.closed.includes(a.id) || st.game.closed.includes(b.id))) continue; // blockaded
    const ca = st.civs[a.civ], cb = st.civs[b.civ]; let tariff = 0, open = 1;
    if (ca !== cb) {
      const rel = S.rel(ca.id, cb.id);
      if (rel.war) continue;
      const la = ca.laws[L.TRADE], lb = cb.laws[L.TRADE];
      open = la === 0 || lb === 0 ? 0.08 : la === 2 && lb === 2 ? 1.25 : 1;
      tariff = (la === 1 ? 0.12 : 0) + (lb === 1 ? 0.12 : 0) - (rel.trade ? 0.14 : 0);
    }
    const tm = sqrt(ca.mul.trade * cb.mul.trade), cap = (a.adults * a.trade * (1 + S.give(a.id, 2)) + b.adults * b.trade * (1 + S.give(b.id, 2))) * 1.6 * tm * open / (1 + r.cost * 0.12);
    let used = 0;
    for (let g = 0; g < 6; g++) {
      const up = a.price[g] < b.price[g], lo = up ? a : b, hi = up ? b : a;
      const gap = hi.price[g] / lo.price[g] - 1 - r.cost * 0.03 * weight[g] / tm - Math.max(0, tariff);
      if (gap <= 0) continue;
      const spare = g === 0 ? Math.max(0, lo.stock[0] - lo.used[0] * 0.98) * 0.5 : lo.stock[g] * 0.25;
      const q = Math.min(spare, hi.used[g] * 0.5, (cap * clamp(gap)) / (VALUE[g] * weight[g] + 0.2));
      if (q < 0.5) continue;
      lo.stock[g] -= q; hi.stock[g] += q; lo.net[g] -= q; hi.net[g] += q;
      used += q * (lo.price[g] + hi.price[g]) * 0.5;
    }
    r.flow += used * 0.3;
    if (ca !== cb) {
      S.rel(ca.id, cb.id).flow += used;
      if (ca.laws[L.TRADE] === 1) ca.treasury += used * 0.05;
      if (cb.laws[L.TRADE] === 1) cb.treasury += used * 0.05;
    }
    a.gdp += used * 0.08; b.gdp += used * 0.08; // provisional, folded in by live()
  }
}

/** Eat, spend, be born, fall ill, age and die. */
export function live(S: Sim, s: Settlement, c: Civ) {
  const pop = popOf(s), eat = need(s), m = c.mul, law = c.laws;
  const ate = Math.min(eat, s.stock[0]); s.fed = eat > 0 ? ate / eat : 1; s.stock[0] -= ate;
  const keep = c.tech[TX.pottery] ? 0.78 : 0.6;
  s.stock[0] = Math.min(s.stock[0] * keep, eat * 0.8);
  let out = s.made[0] * VALUE[0] + s.gdp; s.gdp = 0;
  for (let g = 1; g < 6; g++) {
    const u = Math.min(s.used[g], s.stock[g]); s.stock[g] = Math.min((s.stock[g] - u) * 0.9, s.used[g] * 3 + 10); s.used[g] = u;
    out += s.made[g] * VALUE[g] * (g === 4 ? 0.8 : 1);
  }
  out += (s.trade * 1.6 + s.learn * 2 + c.elite * 2) * s.adults * sqrt(m.craft); // services
  s.gdp = out; s.wage += (out / Math.max(1, pop) - s.wage) * 0.25; s.memory += (s.wage - s.memory) * 0.035;

  // --- disease
  if (s.plague > 0) { s.immune = clamp(s.immune + 0.45); s.plague *= 0.45; if (s.plague < 0.03) s.plague = 0; }
  s.immune *= 0.985;

  // --- vital rates. Crowding and hunger slow births; medicine and schooling drive the demographic transition.
  const med = m.med * (1 + 0.04 * s.infra * (c.tech[TX.sanitation] ? 1.5 : 0.6)) * (1 + S.give(s.id, 4)), crowd = 1 - s.density * s.density, hunger = clamp((1 - s.fed) * 2.2);
  const shift = clamp(0.6 * s.school * s.school + 0.12 * (1 - s.farm) + 0.0025 * Math.min(60, s.wage) + (c.tech[TX.planning] ? 0.14 : 0) - 0.05);
  const births = pop * 0.041 * (0.7 + 0.39 * clamp(crowd, -1, 1)) * (1 - 0.7 * shift) * (1 - 0.75 * hunger);
  const ill = s.plague * 0.24 / sqrt(med), war = c.weary * 0.002, slum = 0.006 * clamp((1 - s.farm) - 0.25) / med;
  const dk = clamp(0.044 / med + hunger * 0.16 + ill + slum, 0, 0.8), da = clamp(0.0115 / sqrt(med) + hunger * 0.06 + ill * 0.7 + war, 0, 0.7), de = clamp(0.088 / pow(med, 0.36) + hunger * 0.16 + ill * 1.3, 0, 0.9);
  const deaths = s.kids * dk + s.adults * da + s.elders * de, up = s.kids / 15.5, old = s.adults / 50;
  s.kids += births - s.kids * dk - up; s.adults += up - s.adults * da - old; s.elders += old - s.elders * de;
  s.growth = (births - deaths) / Math.max(1, pop);
  const lost = pop * hunger * 0.09;
  if (s.fed < 0.9) {
    s.dearth++;
    if (s.dearth === 1 && lost > pop * 0.022 && S.u(2, s.id) < 0.6) {
      S.log('famine', pop > 3e5 ? 3 : 2, [c.id], s.id, `Famine in ${s.name}. The granaries met ${Math.round(s.fed * 100)}% of need.`,
        [['Harvest weather', `${Math.round(s.weather * 100)}% of normal`], ['People per unit of farmland', `${Math.round(s.density * 100)}% of capacity`], ['Food brought in by trade', s.net[0] > eat * 0.01 ? `${Math.round(100 * s.net[0] / eat)}% of need` : 'none']]);
    }
  } else s.dearth = 0;

  // --- inequality
  const g = 0.2 + c.elite * 2.1 + (law[L.LABOUR] === 1 ? 0.13 : law[L.LABOUR] === 0 ? -0.05 : 0.03) + 0.09 * (1 - S.gov(c).free) + 0.07 * clamp(1 - s.farm) + 0.034 * log(Math.max(1, s.wage)) - 0.9 * c.seat[3] - 0.1 * s.school;
  s.gini += (clamp(g, 0.14, 0.78) - s.gini) * 0.05;

  // --- slow assets
  s.school += (clamp(S.schoolTarget(c) + S.give(s.id, 3)) - s.school) * 0.03;
  const build = c.seat[2] * 2.4 * sqrt(m.build) * (1 + 0.5 * (1 - s.farm));
  s.infra = clamp(s.infra + build - s.infra * 0.012, 0, 12 * sqrt(m.build));
  s.walls = clamp(s.walls + (c.mul.build > 1.2 ? 0.01 : 0) + c.weary * 0.03 - 0.008, 0, 1);
}

/** New outbreaks start where people crowd together and travel along trade routes. */
export function epidemics(S: Sim) {
  const st = S.st, live = S.live(); if (!live.length) return;
  for (const s of live) {
    if (s.plague < 0.12) continue;
    for (const id of s.routes) {
      const r = st.routes[id]; if (!r.live) continue;
      const o = st.towns[r.a === s.id ? r.b : r.a]; if (!o.alive || o.plague > 0 || o.strain === s.strain) continue;
      const med = st.civs[o.civ].mul.med, p = clamp(s.plague * 1.5 * (0.35 + pow(r.flow + 1, 0.12) * 0.22) * (1 - o.immune) / sqrt(med));
      if (S.u(3, o.id, s.id) < p) { o.plague = clamp((s.plague / 0.45) * (0.7 + 0.5 * S.u(4, o.id)) * (1 - 0.6 * o.immune)); o.strain = s.strain; }
    }
  }
  const crowd = live.reduce((t, s) => t + sqrt(popOf(s) * (1 - s.farm)), 0);
  if (S.u(5) < 0.0045 * S.cfg.hazard * pow(crowd / 100, 0.42)) {
    let x = S.u(6) * crowd, o = live[0];
    for (const s of live) { x -= sqrt(popOf(s) * (1 - s.farm)); if (x <= 0) { o = s; break; } }
    outbreak(S, o, 0.25 + 0.7 * S.u(7) * S.u(8));
  }
}
const FEVER = ['Red Fever', 'Grey Cough', 'Sweating Sickness', 'Black Pox', 'River Flux', 'Pale Death', 'Bone Ague', 'Spotted Plague', 'Marsh Fever', 'Winter Lung'];
export function outbreak(S: Sim, s: Settlement, sev: number) {
  const st = S.st, c = st.civs[s.civ], med = c.mul.med, v = clamp(sev / pow(med, 0.4));
  s.plague = v; s.strain = ++st.nextStrain;
  const name = FEVER[S.h(9, s.strain) % FEVER.length];
  if (popOf(s) > 4000) S.log('plague', v > 0.5 ? 4 : v > 0.3 ? 3 : 2, [c.id], s.id, `The ${name} breaks out in ${s.name}.`,
    [['Severity', v > 0.5 ? 'catastrophic' : v > 0.3 ? 'severe' : 'moderate'], ['Living off the land', `${Math.round(s.farm * 100)}% farm, the rest live close together`], ['Trade routes that can carry it', String(s.routes.filter(i => st.routes[i].live).length)]]);
}

/** Soil, forest, pollution. Used land wears out; idle land heals. */
export function ecology(S: Sim) {
  const { st, planet: p } = S; let wood = 0, wood0 = 0, soil = 0, used = 0, dirt = 0, bio = 0, area = 0, burn = 0;
  for (const s of S.live()) {
    const c = st.civs[s.civ], law = c.laws[L.NATURE], n = Math.max(1, s.cells.length), press = clamp(s.density), old = c.tech[TX.rotation] ? 0.6 : 1;
    const clear = (0.0026 * press * (1 - 0.35 * law) + 0.02 * clamp(s.made[1] / (n * 60000))) * (law === 2 ? 0.35 : 1), wear = 0.0042 * press * press * old * (1 - 0.32 * law);
    const fossil = c.tech[TX.steam] ? s.made[3] * (c.tech[TX.renewables] ? 0.1 : c.tech[TX.fission] ? 0.7 : 1) * (law === 2 ? 0.5 : 1) : 0; burn += fossil;
    const soot = clamp((s.made[4] * 0.6 + fossil * 3) / (n * 9e6), 0, 1) * (law === 2 ? 0.5 : 1);
    for (const i of s.cells) {
      const cap = p.wood[i];
      st.wood[i] = clamp(st.wood[i] - clear * st.wood[i] + 0.004 * (1 + 1.5 * law) * (cap * (1 - 0.58 * press) - st.wood[i]), 0, 1);
      st.soil[i] = clamp(st.soil[i] - wear * (0.6 + (cap - st.wood[i]) * 0.7) + 0.0035 * (1.04 - st.soil[i]) * (1 + law), 0.25, 1);
      st.dirt[i] += (soot - st.dirt[i]) * 0.06;
    }
  }
  st.co2 += burn * 1.5e-10;
  if (st.year % 5 && st.year > 5) return; // idle land and world totals move slowly, so take them five years at a time
  for (let i = 0; i < p.n; i++) {
    if (!p.land[i]) continue;
    if (st.owner[i] < 0) { st.wood[i] += (p.wood[i] - st.wood[i]) * 0.04; st.soil[i] += (1 - st.soil[i]) * 0.03; st.dirt[i] *= 0.78; }
    else { soil += st.soil[i]; used++; dirt += st.dirt[i]; }
    wood += st.wood[i]; wood0 += p.wood[i];
    if (p.biome[i] !== B.ICE) { area++; bio += (st.owner[i] < 0 ? 1 : 0.45 + 0.5 * (p.wood[i] > 0.05 ? st.wood[i] / p.wood[i] : 0.7)) * (1 - 0.5 * st.dirt[i]); }
  }
  const w = st.world;
  w.wood = wood / wood0; w.soil = used ? soil / used : 1; w.dirt = used ? dirt / used : 0; w.bio = clamp(bio / area - 0.03 * Math.max(0, st.ghg - 1));
}
