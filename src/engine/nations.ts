/** Peoples of the real Earth: today's countries inside their borders, or the first civilizations in their homelands. */
import { clamp, sin } from './dmath.ts';
import { TECHS, TX } from './data.ts';
import { makeLang, placeName } from './names.ts';
import { CITIES, CRADLES, NATIONS, lay, near } from './earth.ts';
import * as eco from './economy.ts';
import * as soc from './society.ts';
import { B } from './planet.ts';
import type { Sim } from './sim.ts';
import type { Settlement } from './state.ts';

/** The real city nearest to a cell, if it is close and its name is free. */
export function cityName(S: Sim, cell: number): string | null {
  const p = S.planet.pos, x = p[cell * 3], y = p[cell * 3 + 1], z = p[cell * 3 + 2], P = spots(S); let best = -1, bs = 0; for (let k = 0; k < CITIES.length; k++) { const d = P[k * 3] * x + P[k * 3 + 1] * y + P[k * 3 + 2] * z, far = 2 * (1 - d); if (far > (1.3 * S.cell) ** 2) continue; const v = (1 - far / (1.35 * S.cell) ** 2) * (1 + Math.min(4, CITIES[k][4] / 150)); if (v > bs && !S.st.towns.some(t => t.alive && t.name === CITIES[k][0])) { bs = v; best = k; } } return best < 0 ? null : CITIES[best][0];
}
let spot: Float64Array | null = null;
function spots(_: Sim): Float64Array { if (!spot) { spot = new Float64Array(CITIES.length * 3); CITIES.forEach(([, a, b], k) => { const r = 3.141592653589793 / 180, c = sin((a + 90) * r); spot![k * 3] = c * sin(b * r); spot![k * 3 + 1] = sin(a * r); spot![k * 3 + 2] = c * sin((b + 90) * r); }); } return spot; }

/** The first civilizations, each where it really arose. */
export function cradles(S: Sim) {
  const n = clamp(Math.round(S.cfg.peoples), 1, CRADLES.length), p = S.planet; for (let k = 0; k < n; k++) {
    const [name, folk, lat, lon] = CRADLES[k], home = near(p.pos, p.n, lat, lon, sin, i => !!p.land[i] && S.st.owner[i] < 0); let b = home, bs = S.site(home); for (let q = 0; q < 6; q++) { const j = p.nbr[home * 6 + q]; if (j >= 0 && S.st.owner[j] < 0 && S.site(j) > bs + 0.25) { bs = S.site(j); b = j; } }
    const c = S.settle(b, S.cfg.founders * (0.85 + 0.3 * S.h(89, k) / 4294967296), k === 0 && S.cfg.people ? S.cfg.people : name, k === 0 ? S.cfg.culture : undefined); if (c && c.name === name) c.adj = folk;
  }
}

/** Today's countries. Borders and cities are real; leaders, faiths and all that follows are invented. */
export function nations(S: Sim) {
  const p = S.planet, st = S.st, E = lay(p.pos, p.nbr, p.n, sin), P = spots(S), held = new Map<number, number[]>(); const cellOf = (k: number, ok: (i: number) => boolean) => { let b = -1, bd = -2; for (let i = 0; i < p.n; i++) { const d = p.pos[i * 3] * P[k * 3] + p.pos[i * 3 + 1] * P[k * 3 + 1] + p.pos[i * 3 + 2] * P[k * 3 + 2]; if (d > bd && ok(i)) { bd = d; b = i; } } return b; };
  // countries too small for the grid still get the cell their capital stands on, if they have the people to matter
  const count = new Int32Array(NATIONS.length + 1), seat = new Set<number>(); for (let i = 0; i < p.n; i++) if (p.land[i]) count[E.realm[i]]++;
  CITIES.forEach((c, k) => { if (c[5] && count[c[3]] === 0 && NATIONS[c[3] - 1][2] >= 0.9) { const i = cellOf(k, j => !!p.land[j]), d = p.pos[i * 3] * P[k * 3] + p.pos[i * 3 + 1] * P[k * 3 + 1] + p.pos[i * 3 + 2] * P[k * 3 + 2]; if (2 * (1 - d) < (0.9 * S.cell) ** 2 && !seat.has(i) && count[E.realm[i]] > 2) { count[E.realm[i]]--; E.realm[i] = c[3]; count[c[3]]++; seat.add(i); } } });
  for (let i = 0; i < p.n; i++) if (p.land[i] && E.realm[i] && p.biome[i] !== B.ICE) { const l = held.get(E.realm[i]); if (l) l.push(i); else held.set(E.realm[i], [i]); }

  // one language and one faith to each region of the world, so neighbours understand each other
  const tongue = new Map<number, number>(), base = new Map<number, number[]>(); const order = [...held.keys()].filter(k => NATIONS[k - 1][2] >= 0.1).sort((a, b) => NATIONS[b - 1][2] - NATIONS[a - 1][2]);
  for (const k of order) { const r = NATIONS[k - 1][4]; if (tongue.has(r)) continue; const l = makeLang(S.cfg.seed, st.langs.length); st.langs.push(l); tongue.set(r, l.id); const cu = [0, 1, 2, 3, 4, 5].map(q => clamp(0.9 * (S.h(90, r, q) / 4294967296 - 0.5), -1, 1)); base.set(r, cu); st.faiths.push({ id: l.id, name: `${l.name} rites`, born: 0, civ: -1, parent: -1, founder: '', cult: cu, zeal: 0.2, souls: 0, folk: true }); }

  const goal = new Map<number, number>(); for (const k of order) {
    const [name, folk, people, income, region, hue] = NATIONS[k - 1], land = held.get(k)!, lang = tongue.get(region)!, cult = base.get(region)!.map((v, q) => clamp(v + 0.5 * (S.h(91, k, q) / 4294967296 - 0.5), -1, 1));
    const c = S.newCiv({ name, capital: st.towns.length, lang, cult, parent: -1 }); c.name = name; c.adj = folk; c.hue = hue; c.faith = lang;
    TECHS.forEach(t => { c.tech[t.id] = t.era <= 6 || (t.era === 7 && (income <= 3 || t.key !== 'fission')) || (t.era === 8 && income <= 2 && ['computing', 'genetics', 'network'].includes(t.key)) || (t.era === 8 && income <= 3 && t.key === 'computing') ? 1 : 0; }); soc.retech(c); c.gov = 6; c.laws = [2, 2, 2, 2, 2, 1, 1]; c.tax = 0.2; c.budget = [0.18, 0.24, 0.26, 0.26, 0.06]; c.legit = 0.82; c.corrupt = 0.06; c.elite = 0.02; c.psi = 0.25; c.stab = 0.9;
    // towns: the capital first, then the largest cities that lie apart, more of them for large and populous countries
    const want = clamp(Math.round(Math.sqrt(land.length) * 1.15 + people / 30), 1, Math.min(34, Math.ceil(land.length / 2.2))), free = new Set(land), own = new Set(land), towns: Settlement[] = [], gap = land.length > 40 ? 1.9 : 1.4;
    const mine = CITIES.map((c2, i) => i).filter(i => CITIES[i][3] === k).sort((a, b) => CITIES[b][5] - CITIES[a][5] || CITIES[b][4] - CITIES[a][4]); const plant = (cell: number, label: string, size: number) => { const t = S.newTown(cell, c, size, label); t.cells = [cell]; towns.push(t); free.delete(cell); goal.set(t.id, size); };
    let first = true; for (const i of mine) { if (towns.length >= want) break; const at = cellOf(i, j => own.has(j)); if (at < 0 || !free.has(at) || towns.some(t => S.dist(t.cell, at) < S.cell * gap)) continue; if (!first && S.site(at) < 0.12) continue; first = false; plant(at, CITIES[i][0], CITIES[i][4]); }
    if (!towns.length) plant(land.reduce((a, b) => (S.site(b) > S.site(a) ? b : a)), name, 10); while (towns.length < want) { let b = -1, bs = 0.5; for (const i of free) { let d = 9; for (const t of towns) d = Math.min(d, S.dist(t.cell, i)); if (d < S.cell * 2.6) continue; const v = S.site(i) + Math.min(6, d / S.cell) * 0.12; if (v > bs) { bs = v; b = i; } } if (b < 0) break; plant(b, cityName(S, b) ?? placeName(st.langs[lang], S.h(92, b)), 8); }
    // every cell inside the border answers to the nearest of its towns
    for (const t of towns) for (const i of [...t.cells]) st.owner[i] = t.id; for (const i of land) { let b = towns[0], d = 9; for (const t of towns) { const e = S.dist(t.cell, i); if (e < d) { d = e; b = t; } } st.owner[i] = b.id; if (i !== b.cell) b.cells.push(i); }
    // people go where the land feeds them and where the cities are, up to what the model can feed
    // farms here yield what they must to feed the country much as it is, within reason
    const crop = towns.reduce((a, t) => a + eco.landOf(S, t).fert, 0) * 0.93 * S.feeds * c.mul.yield * 1.1, need = clamp((people * 1e6) / Math.max(1, crop * 0.7), 0.4, 5); for (const i of land) p.fert[i] *= need;
    const feed = towns.map(t => 0.93 * S.feeds * eco.landOf(S, t).fert * c.mul.yield * 1.1), city = towns.reduce((a, t) => a + goal.get(t.id)!, 0), food = feed.reduce((a, b) => a + b, 0), total = Math.min(people * 1e6, food * 0.72);
    towns.forEach((t, q) => { const n = Math.max(2000, Math.min(total * (0.62 * feed[q] / Math.max(1, food) + 0.38 * goal.get(t.id)! / Math.max(1, city)), Math.max(feed[q] * 0.85, 9000))); goal.set(t.id, n); t.infra = 6 - income * 0.6; t.school = [0.9, 0.85, 0.7, 0.55, 0.4][income - 1]; t.walls = 0; t.immune = 0.6; t.faith = lang; t.cult = cult.map(v => v); t.happy = 62; });
    c.capital = towns[0].id; soc.crown(S, c, true, true);
  }
  for (const i of st.owner.keys()) if (st.owner[i] >= 0) { st.wood[i] *= clamp(1.05 - 0.6 * p.fert[i], 0.25, 1); st.soil[i] = 0.92; } st.co2 = 415; st.ghg = 1.1; st.warm = 1.1; st.sea = 0.2;
  S.dirty(); for (const t of st.towns) { t.routes = []; t.port = 9; } st.routes.length = 0; for (const t of st.towns) S.link(t, st.civs[t.civ], t.id === st.civs[t.civ].capital ? 4 : 0);
  // everyone who shares a border or a busy sea lane already knows the other, and mostly trades
  for (const r of st.routes) { const a = st.towns[r.a].civ, b = st.towns[r.b].civ; if (a === b) continue; const q = S.rel(a, b); q.border++; if (q.met) continue; q.met = 1; q.view = 6 + 26 * (S.h(93, Math.min(a, b), Math.max(a, b)) / 4294967296 - 0.4); if (S.h(94, Math.min(a, b), Math.max(a, b)) / 4294967296 < 0.55) q.trade = 1; }
  for (let i = 0; i < Math.min(S.cfg.supply ? 999 : 24, st.civs.length); i++) for (let j = 0; j < i; j++) { const q = S.rel(i, j); if (!q.met) { q.met = 1; q.view = 4 + 16 * (S.h(93, j, i) / 4294967296 - 0.5); if (S.cfg.supply && S.h(94, j, i) / 4294967296 < 0.22) q.trade = 1; } }
  // let markets, moods and accounts settle before the clock starts
  const share = [0.24, 0.64, 0.12]; for (let k = 0; k < 14; k++) { for (const t of st.towns) { const n = goal.get(t.id)!; t.kids = n * share[0]; t.adults = n * share[1]; t.elders = n * share[2]; if (!k) t.stock = [n * 0.5, 0, 0, 0, 0, 0]; } for (const t of st.towns) eco.produce(S, t, st.civs[t.civ]); eco.trade(S); for (const t of st.towns) { eco.live(S, t, st.civs[t.civ]); soc.mood(S, t, st.civs[t.civ]); } for (const c of st.civs) { soc.aggregate(S, c, S.townsOf(c.id)); soc.treasury(S, c); soc.blocs(S, c); } }
  for (const t of st.towns) { const n = goal.get(t.id)!; t.kids = n * share[0]; t.adults = n * share[1]; t.elders = n * share[2]; t.unrest = Math.min(t.unrest, 0.1); t.happy = Math.max(t.happy, 50); } for (const c of st.civs) { soc.aggregate(S, c, S.townsOf(c.id)); c.debt = 0; c.treasury = c.gdp * 0.08; c.legit = 0.82; c.psi = 0.25; c.weary = 0.34; /* nobody wants a war in the first years */ c.peak = c.pop; c.houses = {}; }
}
void TX;
