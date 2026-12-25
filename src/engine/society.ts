/** Happiness, politics, leaders, laws, science, culture and faith. */
import { HASTE } from './ages.ts';
import { clamp, exp, log, pow, sqrt, unit } from './dmath.ts';
import { D } from './planet.ts';
import { CULTURE, ERAS, GOVS, L, LAWS, POWERS, TECHS, TX, MULS } from './data.ts';
import type { Sim } from './sim.ts';
import type { Civ, Settlement } from './state.ts';
import { popOf } from './economy.ts';
import { handsOn } from './game.ts';
import { houseName, personName, placeName, roman } from './names.ts';

export const gap = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < 6; i++) s += (a[i] - b[i]) ** 2; return sqrt(s / 6); };
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Named contributions to happiness, in points around 50. The UI shows exactly these numbers. */
export function moods(S: Sim, s: Settlement, c: Civ): [string, number][] {
  const g = S.gov(c), y = S.st.year, state = c.laws[L.FAITH] === 1;
  return [
    ['Food', clamp((s.fed - 1) * 90, -40, 0) + 9 * (0.75 - s.density)],
    ['Prosperity', clamp(log(s.wage / 1.3) * 4.2, -5, 13) + clamp(log(s.wage / s.memory) * 40, -12, 8)],
    ['Expectations', -11 * s.school],
    ['Taxes', 5 - c.tax * g.tax * 40],
    ['Inequality', (0.36 - s.gini) * 42],
    ['War', -c.weary * 20],
    ['Disease', -s.plague * 45],
    ['Liberty', 5 - 26 * Math.max(0, clamp(s.school * 1.05 + 0.12 * (1 - s.farm)) - g.free)],
    ['Religion', s.faith === c.faith ? (state ? 4 : 2) : state ? -9 : c.laws[L.FAITH] === 2 ? 1 : -2],
    ['Services', clamp((c.seat[3] * 1.3 + c.seat[2]) * 110, 0, 9) + 0.25 * s.infra],
    ['Environment', -14 * S.st.dirt[s.cell] - 3.2 * Math.max(0, S.st.warm - 0.8) * (S.planet.temp[s.cell] > 14 ? 1 : 0.35)],
    ['Corruption', -c.corrupt * 26],
    ['Belonging', 4 - 11 * gap(s.cult, c.cult) - (s.conquered ? 15 * exp(-(y - s.conquered) / 45) : 0)],
    ['Leadership', (c.ruler.traits[5] - 0.5) * 7],
    ...(S.cityOf(s.id) ? [['Your city', S.give(s.id, 5)] as [string, number]] : []),
  ];
}

export function mood(S: Sim, s: Settlement, c: Civ) {
  let h = 50; for (const [, v] of moods(S, s, c)) h += v;
  s.happy += (clamp(h, 0, 100) - s.happy) * 0.3;
  const t = clamp((49 - s.happy) / 30) + 0.28 * Math.max(0, c.psi - 0.6) + (s.conquered ? 0.25 * exp(-(S.st.year - s.conquered) / 30) : 0) - s.arms * 3;
  s.unrest = clamp(s.unrest + (clamp(t) - s.unrest) * 0.14);
}

export function aggregate(S: Sim, c: Civ, ts: Settlement[]) {
  let pop = 0, gdp = 0, urb = 0, cells = 0, arm = 0, hap = 0, sch = 0, gin = 0, den = 0, wag = 0; const cu = [0, 0, 0, 0, 0, 0];
  for (const s of ts) {
    const p = popOf(s); pop += p; gdp += s.gdp; urb += p * (1 - s.farm); cells += s.cells.length; arm += s.adults * s.arms;
    hap += s.happy * p; sch += s.school * p; gin += s.gini * p; den += s.density * p; wag += s.wage * p;
    for (let k = 0; k < 6; k++) cu[k] += s.cult[k] * p;
  }
  const q = Math.max(1, pop);
  Object.assign(c, { pop, gdp, urban: urb / q, cells, army: arm, towns: ts.length, happy: hap / q, school: sch / q, gini: gin / q, density: den / q, wage: wag / q, peak: Math.max(c.peak, pop) });
  for (let k = 0; k < 6; k++) c.cult[k] += (cu[k] / q - c.cult[k]) * 0.2;
}

/** Work out what knowledge gives. Where ages are earned, knowledge alone does not bring one. */
export function retech(c: Civ, earned = false) {
  const m = c.mul; for (const k of MULS) m[k] = k === 'sail' ? 0 : 1; m.yield = 0.03;
  let era = 0; const n = new Array(ERAS.length).fill(0), all = new Array(ERAS.length).fill(0);
  for (const t of TECHS) { all[t.era]++; if (!c.tech[t.id]) continue; n[t.era]++; for (const k of MULS) { const v = t.fx[k]; if (v) k === 'sail' ? (m[k] += v) : (m[k] *= 1 + v); } }
  for (let e = 1; e < ERAS.length; e++) if (n[e] >= all[e] * 0.4) era = e;
  if (earned) return false; const was = c.era; c.era = era; return era > was;
}

/** Can this people get hold of a raw material, at home or from a trading partner? */
export function access(S: Sim, c: Civ, dep: number): boolean {
  const st = S.st, own = (id: number) => S.townsOf(id).some(s => s.cells.some(i => st.dep[i] === dep));
  if (own(c.id)) return true;
  for (const r of S.rels(c.id)) if (r.met && !r.war && r.flow > 1 && own(r.a === c.id ? r.b : r.a)) return true;
  return false;
}

/** Years until each discovery at the present pace, -1 for what cannot be studied now. The same sum as in `science`. */
export function outlook(S: Sim, c: Civ): number[] {
  const st = S.st, know = S.rels(c.id).filter(r => r.met && !r.war).map(r => st.civs[r.a === c.id ? r.b : r.a]).filter(o => o.alive), openness = (0.6 + 0.5 * c.cult[1]) * (c.laws[L.TRADE] === 0 ? 0.35 : c.laws[L.TRADE] === 2 ? 1.25 : 1);
  return TECHS.map(t => { if (c.tech[t.id] || (S.cfg.ages && t.era > c.era) || !t.pre.every(p => c.tech[p]) || !t.need.every(d => access(S, c, d))) return -1; let k = 0; for (const o of know) k += o.tech[t.id]; const sp = know.length ? k / know.length : 0; return Math.max(1, Math.ceil((t.cost - c.prog[t.id]) / Math.max(1e-9, c.science * (1 + 4.5 * sp * Math.max(0.1, openness))))); });
}

export function science(S: Sim, c: Civ) {
  const st = S.st, g = S.gov(c), inv = c.cult[5];
  c.science = S.cfg.pace * 0.047 * pow(c.pop, 0.3) * c.mul.sci * g.sci * (0.62 + 1.5 * c.school) * (0.8 + 0.5 * c.urban) * (1 + 0.35 * inv) * (0.85 + 0.3 * c.ruler.traits[3]) * (0.8 + 0.3 * c.stab);
  if (S.cfg.ages) c.science *= HASTE[c.era];
  if (S.st.gov) for (const q of S.st.gov.cities) if (S.st.towns[q.town].civ === c.id) c.science *= 1 + q.give[6];
  const know = S.rels(c.id).filter(r => r.met && !r.war).map(r => st.civs[r.a === c.id ? r.b : r.a]).filter(o => o.alive);
  const spread = (t: number) => { let k = 0; for (const o of know) k += o.tech[t]; return know.length ? k / know.length : 0; };
  const openness = (0.6 + 0.5 * c.cult[1]) * (c.laws[L.TRADE] === 0 ? 0.35 : c.laws[L.TRADE] === 2 ? 1.25 : 1);
  if (c.focus < 0 || c.tech[c.focus] || S.blocked(`tech:${c.id}:${c.focus}`)) {
    const war = S.atWar(c.id) ? 2.2 : 1, coast = S.townsOf(c.id).filter(s => s.coastal).length / Math.max(1, c.towns), sick = S.townsOf(c.id).some(s => s.plague > 0.1) ? 2.5 : 1;
    let best = -1, bw = -1;
    for (const t of TECHS) {
      if (c.tech[t.id] || (S.cfg.ages && t.era > c.era) || !t.pre.every(p => c.tech[p]) || S.blocked(`tech:${c.id}:${t.id}`) || !t.need.every(d => access(S, c, d))) continue;
      const tag = { food: 0.6 + 1.8 * c.density, war: war * (0.8 + 0.6 * c.cult[0]), sea: 0.25 + 1.3 * coast, health: 0.8 * sick, state: 1, mind: 1 + 0.5 * inv, craft: 1.1 }[t.tag];
      const w = Math.max(0.05, tag) * (1 + 3 * spread(t.id)) / pow(t.cost, 0.45) * (0.35 + S.u(20, c.id, t.id)) * (t.key === 'farming' ? 3 : 1);
      if (w > bw) { bw = w; best = t.id; }
    }
    c.focus = best;
  }
  if (c.focus < 0) return;
  const t = TECHS[c.focus], sp = spread(t.id);
  c.prog[t.id] += c.science * (1 + 4.5 * sp * Math.max(0.1, openness));
  if (c.prog[t.id] < t.cost) return;
  learn(S, c, t.id, sp, know.length);
}

export function learn(S: Sim, c: Civ, id: number, sp = 0, contacts = 0) {
  const t = TECHS[id], st = S.st; c.tech[id] = 1; c.prog[id] = t.cost; c.focus = -1;
  const first = !st.civs.some(o => o.id !== c.id && o.tech[id]), up = retech(c, !!S.cfg.ages), cap = st.towns[c.capital];
  if (!cap) return;
  if (first) st.world.techs++;
  const why: [string, string][] = [['Research effort', `${c.science.toFixed(1)} a year against a cost of ${Math.round(t.cost)}`], ['Literacy', pct(c.school)], ['Known to neighbours', contacts ? `${pct(sp)} of ${contacts} peoples in contact` : 'no contact with others']];
  if (first || t.era >= c.era) S.log('tech', first ? (t.era >= 6 || ['farming', 'writing', 'iron', 'printing', 'steam'].includes(t.key) ? 5 : 3) : 1, [c.id], cap.id,
    first ? `${S.pick(21, id, [`${c.name} discovers ${lower(t.name)}, the first people to do so.`, `First in the world: ${lower(t.name)}, in ${cap.name}.`, `Workshops in ${cap.name} master ${lower(t.name)}. No one else has it.`])}` : `${c.name} adopts ${lower(t.name)}${sp > 0.3 ? ' from its neighbours' : ''}.`, why, `tech:${c.id}:${id}`, { tech: id });
  if (up && c.era > 1) S.log('culture', 3, [c.id], cap.id, `${c.name} enters the ${ERAS[c.era]} age.`, [['Technologies', String(c.tech.reduce((a, b) => a + b, 0))], ['Income per head', c.wage.toFixed(1)]]);
}
const lower = (s: string) => (s.startsWith('The ') ? 'the ' + s.slice(4) : s[0].toLowerCase() + s.slice(1));

// ------------------------------------------------------------------ government

export function treasury(S: Sim, c: Civ) {
  const g = S.gov(c), war = S.atWar(c.id), reach = Math.min(1, 0.45 + 0.25 * pow(c.mul.admin, 0.6)), gdp = Math.max(1, c.gdp);
  c.revenue = c.gdp * c.tax * g.tax * reach * (1 - c.corrupt);
  let out = 0; const cost = [1, 1, 1, 1, 1];
  for (let k = 0; k < 5; k++) { const x = c.revenue * c.budget[k] * cost[k]; out += x; c.seat[k] += (x / gdp - c.seat[k]) * 0.3; }
  if (S.st.game) out -= c.revenue * c.budget[0] * 0.6; else if (war) out += c.revenue * 0.35; // rulers pay their armies from the treasury themselves
  c.treasury += c.revenue - out - c.debt * 0.035;
  if (c.treasury < 0) { c.debt -= c.treasury; c.treasury = 0; } else if (c.debt > 0) { const p = Math.min(c.debt, c.treasury * 0.5); c.debt -= p; c.treasury -= p; }
  c.treasury = Math.min(c.treasury, c.gdp * (S.st.game ? 0.7 : 1.5));
  if (c.tech[TX.coinage]) { const x = clamp(c.debt / gdp - 0.35, 0, 1.5) * 0.12; c.coin = clamp(c.coin * (1 + x) * 0.995, 1, 1e4); } else c.debt = Math.min(c.debt, gdp * 0.3);
  // Corruption grows with reach beyond what administration can supervise.
  const size = c.towns / (5 * pow(c.mul.admin, 0.75) * g.reach);
  c.corrupt += (clamp(g.corrupt + 0.07 * Math.max(0, size - 0.7) + 0.12 * (c.ruler.traits[4] - 0.45) - 0.06 * c.school, 0.01, 0.6) - c.corrupt) * 0.06;
  // Soldiers
  const mil = [0.35, 0.7, 1.5][c.laws[L.ARMY]], pay = Math.max(1, c.wage), share = clamp(0.0035 + (c.seat[0] * c.wage) / (0.56 * pay * mil * 1.7) + (c.laws[L.ARMY] === 1 && war ? 0.018 : 0), 0.002, 0.12);
  for (const s of S.townsOf(c.id)) { s.arms += (share - s.arms) * 0.2; s.learn += (clamp(0.0006 + c.seat[1] * 0.8 * (c.laws[L.SCHOOL] + 0.3), 0, 0.1) - s.learn) * 0.1; }
  if (c.debt > gdp * 0.9 && S.u(30, c.id) < 0.12) {
    S.log('economy', 3, [c.id], c.capital, `${c.name} defaults on its debts. Lenders are ruined and trade stalls.`, [['Debt', `${pct(c.debt / gdp)} of yearly output`], ['Revenue', `${pct(c.revenue / gdp)} of output`], ['At war', war ? 'yes' : 'no']]);
    c.debt *= 0.25; c.legit = clamp(c.legit - 0.18); c.elite *= 0.85; for (const s of S.townsOf(c.id)) s.wage *= 0.88;
  } else if (c.tech[TX.banking] && S.u(31, c.id) < 0.006 * (c.laws[L.TRADE] === 2 ? 1.5 : 1)) {
    S.log('economy', 2, [c.id], c.capital, `A credit panic empties the counting houses of ${S.st.towns[c.capital].name}.`, [['Trade policy', LAWS[L.TRADE].opts[c.laws[L.TRADE]]], ['Banking', 'established']]);
    for (const s of S.townsOf(c.id)) s.wage *= 0.93; c.legit = clamp(c.legit - 0.05);
  }
}

export function blocs(S: Sim, c: Civ) {
  const ts = S.townsOf(c.id), q = Math.max(1, c.pop); let tr = 0, fm = 0; for (const s of ts) { const p = popOf(s); tr += (s.trade + 0.35 * s.craft) * p; fm += s.farm * p; }
  tr /= q; fm /= q; const lab = c.laws[L.LABOUR];
  const raw = [
    (0.15 + c.gini) * (0.35 + fm) * (lab === 1 ? 1.35 : lab === 0 ? 0.6 : 0.95),
    0.14 + 0.32 * clamp(0.5 + c.cult[2] * 0.5) * (c.laws[L.FAITH] === 1 ? 1.35 : 1) * (1 - 0.6 * c.school) + 5 * c.seat[4],
    0.05 + 2.4 * tr + 0.12 * c.urban * log(c.mul.trade + 1),
    0.24 + 0.85 * c.school + 0.35 * c.urban - (lab === 1 ? 0.12 : 0),
    0.08 + 9 * (c.army / (0.56 * q)) + (c.laws[L.ARMY] === 2 ? 0.14 : 0) + 0.12 * clamp(c.cult[0]) + 0.15 * c.weary,
  ];
  let t = 0; for (const v of raw) t += v;
  for (let k = 0; k < 5; k++) c.power[k] += (raw[k] / t - c.power[k]) * 0.1;
}

/** Turchin-style political stress: popular distress x elite overproduction x failing state. */
export function stress(S: Sim, c: Civ): { mass: number; elite: number; state: number } {
  const slots = 0.012 + 0.016 * S.gov(c).tax * pow(c.mul.admin, 0.35), hunger = clamp(c.density - 0.55, 0, 1) * 1.5, wage = S.townsOf(c.id).reduce((t, s) => t + popOf(s) * clamp(1.05 - s.wage / s.memory, 0, 0.6), 0) / Math.max(1, c.pop);
  return { mass: 0.35 + hunger + wage * 2.5 + Math.max(0, 48 - c.happy) / 30, elite: 0.35 + 0.75 * c.elite / slots, state: 0.35 + 1.1 * (1 - c.legit) + 0.6 * clamp(c.debt / Math.max(1, c.gdp), 0, 1.5) };
}

export function suits(S: Sim, c: Civ, g: number): number {
  const v = GOVS[g]; if (v.need && !c.tech[TX[v.need]]) return -1;
  let s = 0; for (let k = 0; k < 5; k++) s += v.like[k] * c.power[k];
  s += 0.12 * (c.cult[4] < 0 ? v.free : 1 - v.free) * Math.abs(c.cult[4]) + (g === 3 ? 0.2 * c.cult[2] : 0) + (g === 7 ? 0.08 * c.cult[3] + 0.34 * clamp(c.psi - 0.6, 0, 1.2) + 0.12 * c.weary : 0) + (g === 5 ? 0.12 * clamp(c.psi - 0.8) + 0.05 * clamp(c.towns / 12) : 0);
  s += 0.14 * (unit(S.cfg.seed, 97, c.id, g) - 0.5); // custom: each people has a lasting taste for some forms
  if (g === 0) s -= clamp((c.pop - 2500) / 9000, 0, 2); if (g === 1) s -= clamp((c.pop - 5e4) / 4e5, 0, 1.4);
  if (g === 5) s -= c.towns < 7 ? 0.6 : 0; if (g === 6) s -= 0.35 * clamp(0.32 - c.school, 0, 1) * 3;
  s -= 0.05 * clamp(c.towns / (5 * pow(c.mul.admin, 0.75) * v.reach) - 1, 0, 4);
  return s;
}

export function politics(S: Sim, c: Civ) {
  const st = S.st, y = st.year, g = S.gov(c), r = c.ruler;
  const x = stress(S, c); c.psi += (x.mass * x.elite * x.state - c.psi) * 0.12;
  // Elites multiply while labour is cheap and shrink when opportunity runs out.
  c.elite = clamp(c.elite + c.elite * (0.011 * clamp(c.density * 1.2 + c.gini - 0.55, -0.5, 1) + (c.laws[L.LABOUR] === 1 ? 0.002 : 0) + 0.004 * c.school - 0.005 * c.laws[L.LABOUR] / 2 - 0.05 * Math.max(0, c.elite - 0.05)), 0.004, 0.09);
  const good = (c.happy - 48) / 60 + g.legit * 0.55 + 0.35 * (r.traits[5] - 0.5) + (c.laws[L.FAITH] === 1 ? 0.07 : 0) + 1.5 * c.seat[4] - 0.4 * c.corrupt + 0.12;
  c.legit = clamp(c.legit + (clamp(good, 0.03, 0.97) - c.legit) * 0.05);
  c.stab += (clamp(1.12 - c.psi * 0.55 - c.weary * 0.12) - c.stab) * 0.15;

  succession(S, c);
  if (S.pinned(c, 'gov')) return;
  let best = c.gov, bs = suits(S, c, c.gov); const cur = bs;
  for (let k = 0; k < GOVS.length; k++) { const v = suits(S, c, k); if (v > bs) { bs = v; best = k; } }
  const sinceGov = y - c.govSince;
  // --- crisis: the state breaks
  if (c.psi > 0.95 && sinceGov > 12 && S.u(33, c.id) < 0.045 * (c.psi - 0.75)) {
    const why: [string, string][] = [['Popular distress', x.mass.toFixed(2)], ['Too many elites for too few posts', x.elite.toFixed(2)], ['State weakness', x.state.toFixed(2)], ['Stress index', `${c.psi.toFixed(2)}, danger above 0.95`]];
    if (c.towns >= 5 && S.u(34, c.id) < 0.5 && civilWar(S, c, why)) { relax(S, c); return; }
    const key = `gov:${c.id}`; if (S.blocked(key)) { relax(S, c, 0.8); return; }
    let to = best; if (to === c.gov) { let v = -9; for (let k = 0; k < GOVS.length; k++) if (k !== c.gov) { const q = suits(S, c, k); if (q > v && q >= 0) { v = q; to = k; } } }
    const coup = c.power[4] > 0.24 || S.u(35, c.id) < 0.3;
    if (to === c.gov || to < 0) to = c.gov;
    S.log(coup ? 'reform' : 'revolt', 4, [c.id], c.capital, to === c.gov ? `${r.name} is overthrown in ${S.capName(c)}, but the ${g.name.toLowerCase()} survives.` : `${coup ? 'Coup' : 'Revolution'} in ${c.name}. The ${g.name.toLowerCase()} falls and a ${GOVS[to].name.toLowerCase()} takes its place.`, why, key, { from: c.gov, to });
    setGov(S, c, to); crown(S, c, true); relax(S, c); for (const s of S.townsOf(c.id)) { s.adults *= 0.975; s.infra *= 0.9; }
    return;
  }
  // --- reform: power has shifted and the constitution follows
  if (best !== c.gov && sinceGov > 25 && !(S.st.game && handsOn(S, c.id)) && bs - cur > 0.035 + 0.1 * c.legit && S.u(36, c.id) < 0.05 && !S.blocked(`gov:${c.id}`)) {
    const top = c.power.indexOf(Math.max(...c.power));
    S.log('reform', c.pop > 20000 ? 3 : 2, [c.id], c.capital, best > c.gov && c.gov < 2 ? `${c.name} becomes a ${GOVS[best].name.toLowerCase()} under ${r.name}.` : `${c.name} reforms itself from ${art(g.name)} into ${art(GOVS[best].name)}.`,
      [['Strongest bloc', `${POWERS[top]}, ${pct(c.power[top])} of influence`], ['Fit of the old order', cur.toFixed(2)], ['Fit of the new', bs.toFixed(2)], ['Population', S.num(c.pop)]], `gov:${c.id}`, { from: c.gov, to: best });
    setGov(S, c, best); if (GOVS[best].term || g.term) crown(S, c, false);
  }
}
const art = (s: string) => (/^[aeiou]/i.test(s) ? 'an ' : 'a ') + s.toLowerCase();
function setGov(S: Sim, c: Civ, g: number) { c.gov = g; c.govSince = S.st.year; c.legit = clamp(0.5 * c.legit + 0.5 * GOVS[g].legit + 0.05); }
function relax(S: Sim, c: Civ, k = 0.55) { c.elite *= k; c.debt *= 0.4; c.psi *= 0.5; for (const s of S.townsOf(c.id)) s.unrest *= 0.6; }

/** The rival faction takes the towns farthest from the capital. */
function civilWar(S: Sim, c: Civ, why: [string, string][]): boolean {
  if (S.blocked(`gov:${c.id}`)) return false;
  const ts = S.townsOf(c.id), cap = S.st.towns[c.capital], far = ts.filter(s => s !== cap).map(s => ({ s, d: S.dist(s.cell, cap.cell) + s.unrest * 0.3 + S.u(37, s.id) * 0.1 })).sort((a, b) => b.d - a.d || a.s.id - b.s.id);
  const seat = far[0].s, take = ts.filter(s => s !== cap && S.dist(s.cell, seat.cell) < S.dist(s.cell, cap.cell)).slice(0, Math.floor(ts.length * 0.6));
  if (take.length < 2) return false;
  const n = split(S, c, take, `Civil war splits ${c.name}. ${take.length} settlements follow a rival court at ${seat.name}.`, why, 4, `gov:${c.id}`);
  const rel = S.rel(c.id, n.id); rel.war = S.st.year; rel.wars++; rel.cause = 'the civil war'; rel.view = -70; return true;
}

export function split(S: Sim, c: Civ, ts: Settlement[], txt: string, why: [string, string][], w: number, key: string): Civ {
  const st = S.st, seat = ts.reduce((a, b) => (popOf(b) > popOf(a) ? b : a)), name = seat.name;
  const n = S.newCiv({ name, capital: seat.id, lang: S.childLang(c.lang), cult: seat.cult.map((v, k) => clamp(v + (S.u(38, seat.id, k) - 0.5) * 0.5, -1, 1)), parent: c.id });
  n.tech = [...c.tech]; n.prog = [...c.prog]; n.gov = c.gov; n.laws = [...c.laws]; n.faith = seat.faith; n.budget = [...c.budget]; n.tax = c.tax * 0.8; n.elite = c.elite * 0.7; n.legit = 0.66; n.coin = 1; n.power = [...c.power]; n.seat = [...c.seat]; if (S.cfg.ages) n.era = c.era; retech(n, !!S.cfg.ages);
  for (const s of ts) { s.civ = n.id; s.unrest *= 0.3; s.conquered = 0; s.lang = s === seat ? n.lang : s.lang; }
  S.dirty(); aggregate(S, n, S.townsOf(n.id)); if (S.townsOf(c.id).length) aggregate(S, c, S.townsOf(c.id));
  crown(S, n, true, true);
  for (const r of S.rels(c.id)) if (r.met) { const o = r.a === c.id ? r.b : r.a; if (o !== n.id) { const q = S.rel(n.id, o); q.met = st.year; q.view = r.view * 0.5; } }
  const rel = S.rel(c.id, n.id); rel.met = st.year; rel.view = -40; rel.truce = st.year + 12;
  S.log('split', w, [c.id, n.id], seat.id, txt, why, key, { child: n.id }); return n;
}

export function secession(S: Sim, c: Civ) {
  if (c.towns < 3) return;
  const cap = S.st.towns[c.capital];
  for (const s of S.townsOf(c.id)) {
    if (s === cap || s.unrest < 0.52) continue;
    const far = S.dist(s.cell, cap.cell) / (0.35 * S.gov(c).reach * pow(c.mul.admin, 0.4)), alien = gap(s.cult, c.cult) + (s.faith !== c.faith ? 0.2 : 0) + (s.conquered ? 0.3 : 0);
    const p = 0.075 * (s.unrest - 0.45) * (0.35 + clamp(far, 0, 1.6) + alien);
    if (S.u(40, s.id) >= p) continue;
    const key = `split:${s.id}`; if (S.blocked(key)) { s.unrest *= 0.8; continue; }
    const group = [s], seen = new Set([s.id]);
    for (let i = 0; i < group.length && group.length < c.towns * 0.5; i++) for (const rid of group[i].routes) {
      const r = S.st.routes[rid]; if (!r.live) continue; const o = S.st.towns[r.a === group[i].id ? r.b : r.a];
      if (o.alive && o.civ === c.id && o !== cap && !seen.has(o.id) && o.unrest > 0.34) { seen.add(o.id); group.push(o); }
    }
    const top = moods(S, s, c).sort((a, b) => a[1] - b[1]).slice(0, 2);
    split(S, c, group, group.length > 1 ? `${s.name} and ${group.length - 1} other settlement${group.length > 2 ? 's' : ''} break away from ${c.name}.` : `${s.name} declares independence from ${c.name}.`,
      [['Unrest', pct(s.unrest)], ['Distance from the capital', `${Math.round(S.dist(s.cell, cap.cell) * 6371)} km`], ...top.map(([k, v]) => [`${k} weighs on mood`, v.toFixed(0)] as [string, string])], group.length > 2 ? 4 : 3, key);
    return;
  }
}

// ---------------------------------------------------------------------- rulers

function succession(S: Sim, c: Civ) {
  const y = S.st.year, r = c.ruler, age = y - r.born, g = S.gov(c), risk = 0.004 + exp((age - 82) / 9) + (c.psi > 0.8 ? 0.012 : 0);
  if (g.term && y - r.since >= g.term) { if (S.u(41, c.id) < 0.45 && y - r.since < g.term * 2) return; crown(S, c, false); return; }
  if (S.u(42, c.id) >= risk) return;
  const young = age < 45 && c.psi > 0.7;
  if (young && c.pop > 2e4) S.log('rule', 3, [c.id], c.capital, `${r.name} of ${c.name} is murdered after ${y - r.since === 1 ? 'one year' : y - r.since ? `${y - r.since} years` : 'mere months'} in power.`, [['Stress index', c.psi.toFixed(2)], ['Legitimacy', pct(c.legit)]], `ruler:${c.id}`);
  const heirless = !g.term && S.u(39, c.id) < 0.13;
  if (heirless && c.pop > 2e4) S.log('rule', 3, [c.id], c.capital, `${r.name} of ${c.name} dies without an heir. House ${r.houseName} ends after ${r.gen} generation${r.gen > 1 ? 's' : ''}.`, [['Age', String(age)], ['Legitimacy', pct(c.legit)]]);
  crown(S, c, g.term > 0 || heirless || (young && S.u(43, c.id) < 0.5));
}

/** Install a new ruler. Dynasties continue unless `fresh`. */
export function crown(S: Sim, c: Civ, fresh: boolean, quiet = false) {
  const st = S.st, y = st.year, g = S.gov(c), l = st.langs[c.lang], id = st.nextPerson++, old = c.ruler, heir = !fresh && !g.term && old.id >= 0;
  const h = S.h(44, c.id, id), given = personName(l, h % 40), house = heir ? old.house : id;
  const num = (c.houses[given] = (c.houses[given] ?? 0) + 1), traits = [0, 1, 2, 3, 4, 5].map(k => clamp(0.08 + 0.84 * S.u(45, id, k) * (heir ? 0.75 : 1) + (heir ? old.traits[k] * 0.22 : 0)));
  c.ruler = { id, name: g.term ? `${given} ${houseName(l, h % 97)}` : num > 1 ? `${given} ${roman(num)}` : given, born: y - Math.floor(heir ? 18 + 26 * S.u(46, id) : 32 + 22 * S.u(46, id)), since: y, traits, house, houseName: heir ? old.houseName : houseName(l, h % 89), gen: heir ? old.gen + 1 : 1, num };
  const best = traits.indexOf(Math.max(...traits)), word = ['ambitious', 'cautious', 'pious', 'curious', 'grasping', 'beloved'][best];
  if (!quiet && !(g.term && best !== 0 && S.u(47, id) < 0.7)) S.log('rule', fresh && !g.term ? 2 : 1, [c.id], c.capital, heir ? `${c.ruler.name}, ${word}, inherits power in ${c.name}.` : `${c.ruler.name}, ${word}, becomes ${g.ruler.toLowerCase()} of ${c.name}.`, [['Age', String(y - c.ruler.born)], ['House', `${c.ruler.houseName}, generation ${c.ruler.gen}`]], undefined, { ruler: c.ruler.name, house: c.ruler.houseName, gov: c.gov });
  if (!g.term && fresh && !quiet) c.legit = clamp(c.legit - 0.06);
}

/** Every five years the government reconsiders its laws, taxes and budget. */
export function policy(S: Sim, c: Civ) {
  const y = S.st.year; if (S.st.game && handsOn(S, c.id)) return; if ((y + c.id) % 5) return;
  const p = c.power, t = c.ruler.traits, war = S.atWar(c.id), ts = S.townsOf(c.id), has = (k: string | null) => !k || c.tech[TX[k]] > 0;
  const wood = ts.reduce((a, s) => a + s.cells.reduce((b, i) => b + S.st.wood[i] / Math.max(0.1, S.planet.wood[i]), 0) / s.cells.length, 0) / Math.max(1, ts.length), mix = ts.filter(s => s.faith !== c.faith).length / Math.max(1, ts.length), dirt = ts.reduce((a, s) => a + S.st.dirt[s.cell], 0) / Math.max(1, ts.length);
  const want: [number, [string, string]][] = [
    [p[3] + p[2] > 0.47 && has('law') ? 2 : p[0] > 0.24 && c.pop > 8000 && c.gini > 0.3 ? 1 : c.pop > 8000 ? (has('law') && p[0] < 0.22 ? 2 : c.laws[0]) : 0, ['Influence of workers and merchants', pct(p[3] + p[2])]],
    [c.gov === 3 || (p[1] > 0.2 && t[2] > 0.5) ? 1 : has('law') && (mix > 0.25 || c.school > 0.35 || c.cult[1] > 0.4) ? 2 : c.laws[1], ['Settlements of another faith', pct(mix)]],
    [c.cult[1] < -0.45 && p[2] < 0.24 ? 0 : p[2] > 0.27 || c.cult[1] > 0.45 ? 2 : 1, ['Merchant influence', pct(p[2])]],
    [has('printing') && (c.gov === 6 || p[3] > 0.3 || t[3] > 0.75) ? 2 : has('writing') ? 1 : 0, ['Commoner influence', pct(p[3])]],
    [has('coinage') && (p[4] > 0.17 || t[0] > 0.7 || c.gov === 5) ? 2 : war ? 1 : p[4] < 0.12 ? 0 : c.laws[4], ['At war', war ? 'yes' : 'no']],
    [has('method') && (dirt > 0.25 || S.st.ghg > 1.3) && c.school > 0.45 ? 2 : wood < 0.45 && t[1] > 0.4 ? 1 : wood > 0.7 ? 0 : c.laws[5], ['Forest left', pct(clamp(wood))]],
    [c.cult[1] > 0.25 ? 2 : c.cult[1] < -0.3 || (war && c.gov === 7) ? 0 : 1, ['Culture', c.cult[1] > 0 ? 'outward' : 'insular']],
  ];
  want.forEach(([v, why], k) => {
    if (v === c.laws[k] || !has(LAWS[k].need[v]) || S.pinned(c, `law.${k}`) || S.blocked(`law:${c.id}:${k}`) || S.u(48, c.id, k) > 0.28) return;
    const from = c.laws[k]; c.laws[k] = v;
    S.log('reform', c.pop > 3e5 ? 2 : 1, [c.id], c.capital, `${LAWS[k].name} law changes in ${c.name}: ${LAWS[k].opts[from].toLowerCase()} gives way to ${LAWS[k].opts[v].toLowerCase()}.`, [why, ['Ruler', c.ruler.name]], `law:${c.id}:${k}`, { law: k, from, to: v });
  });
  if (!S.pinned(c, 'tax')) c.tax = clamp(c.tax + (clamp(0.11 + 0.14 * t[0] + (war ? 0.09 : 0) + 0.12 * clamp(c.debt / Math.max(1, c.gdp)) - 0.12 * p[3] + 0.1 * c.school, 0.03, 0.5) - c.tax) * 0.3, 0.02, 0.6);
  const w = [0.16 + 0.35 * p[4] + (war ? 0.35 : 0) + 0.12 * c.cult[0], (c.laws[3] ? 0.1 : 0.01) + (c.laws[3] === 2 ? 0.2 : 0) + 0.08 * t[3], 0.22 + 0.12 * t[1], 0.03 + 0.4 * p[3] * (c.era >= 6 ? 1.6 : 0.5), 0.05 + 0.42 * p[1] + 0.08 * t[2]];
  let sum = 0; for (const v of w) sum += v; const total = war ? 1.1 : c.debt > c.gdp * 0.15 ? 0.84 : 0.98;
  for (let k = 0; k < 5; k++) if (!S.pinned(c, `budget.${k}`)) c.budget[k] += ((w[k] / sum) * total - c.budget[k]) * 0.4;
}

// ------------------------------------------------------------- culture and faith

export function culture(S: Sim, s: Settlement, c: Civ) {
  const st = S.st;
  for (let k = 0; k < 6; k++) {
    let pull = (c.cult[k] - s.cult[k]) * 0.006 * (1 + c.school + 0.4 * c.mul.admin / 3) + (S.u(50, s.id, k) - 0.5) * 0.035;
    if (k === 0) pull += 0.008 * c.weary - 0.0012; if (k === 5) pull += 0.004 * s.school - 0.0006; if (k === 2) pull -= 0.006 * s.school - 0.001; if (k === 3) pull -= 0.003 * clamp(1 - s.farm - 0.3);
    if (k === 1) pull += 0.0025 * clamp(s.routes.length / 6 - 0.4) - 0.0006; if (k === 4) pull += 0.003 * (s.gini - 0.38) - 0.003 * s.school;
    s.cult[k] = clamp(s.cult[k] + pull - s.cult[k] * 0.0018, -1, 1);
  }
  const rid = s.routes.length ? s.routes[S.h(51, s.id) % s.routes.length] : -1;
  if (rid >= 0 && st.routes[rid].live) {
    const o = st.towns[st.routes[rid].a === s.id ? st.routes[rid].b : st.routes[rid].a];
    if (o.alive) {
      const f = 0.012 * (o.civ === s.civ ? 1 : 0.5 * (1 + c.cult[1])); for (let k = 0; k < 6; k++) s.cult[k] += (o.cult[k] - s.cult[k]) * f;
      convert(S, s, c, o);
    }
  }
  if (c.laws[L.FAITH] === 1 && s.faith !== c.faith && S.u(52, s.id) < 0.012 + 0.2 * c.seat[4]) s.faith = c.faith;
  if (s.lang !== c.lang && S.u(53, s.id) < 0.002 + 0.02 * s.school) s.lang = c.lang;
}
function convert(S: Sim, s: Settlement, c: Civ, o: Settlement) {
  if (o.faith === s.faith) return;
  const F = S.st.faiths, a = F[o.faith], b = F[s.faith], fit = gap(b.cult, s.cult) - gap(a.cult, s.cult);
  const p = 0.02 * a.zeal * (a.folk ? 0.05 : 1) * (b.folk ? 2.6 : 0.7) * (1 + fit) * (S.st.civs[o.civ].faith === o.faith ? 1.2 : 1) * (c.laws[L.FAITH] === 1 && s.faith === c.faith ? 0.3 : 1) * (1 - 0.6 * s.school);
  if (S.u(54, s.id) >= p) return;
  s.faith = o.faith;
  if (s.id === c.capital && c.faith !== s.faith && !S.blocked(`convert:${c.id}`)) {
    const old = F[c.faith]; c.faith = s.faith;
    S.log('faith', a.folk ? 1 : 3, [c.id], s.id, `${c.name} takes up ${a.name}, leaving ${old.folk ? 'the old rites' : old.name} behind.`, [['Carried from', o.name], ['Fit with local values', fit > 0.05 ? 'closer than the old faith' : 'similar'], ['Zeal', pct(a.zeal)]], `convert:${c.id}`);
  }
}
const DOCTRINE = [['the Peaceful Way', 'the Sword Oath'], ['the Inner Path', 'the Open Road'], ['the Plain Truth', 'the Radiant Host'], ['the Lone Lamp', 'the Common Table'], ['the Level Field', 'the Golden Ladder'], ['the First Law', 'the New Dawn']];
export function prophets(S: Sim) {
  const st = S.st, alive = st.faiths.filter(f => !f.folk && f.souls > 0).length;
  for (const s of S.live()) {
    const c = st.civs[s.civ], pop = popOf(s); if (pop < 12000 || !c.tech[TX.writing]) continue;
    const f = st.faiths[s.faith], schism = !f.folk, p = (schism ? 0.00005 : 0.00026) * (1 + 5 * s.unrest) * (1 + s.cult[2]) * (alive > 9 ? 0.15 : 1) * (1 - s.school) * (schism && c.tech[TX.printing] ? 3 : 1);
    if (S.u(55, s.id) >= p || S.blocked(`faith:${s.id}`)) continue;
    const l = st.langs[s.lang], who = personName(l, S.h(56, s.id)), cult = s.cult.map((v, k) => clamp(v + (S.u(57, s.id, k) - 0.5) * 1.4, -1, 1));
    let k = 0; for (let i = 1; i < 6; i++) if (Math.abs(cult[i]) > Math.abs(cult[k])) k = i;
    let name: string = schism ? `Reformed ${f.name.replace(/^(the|Reformed) /, '')}` : DOCTRINE[k][cult[k] > 0 ? 1 : 0];
    if (st.faiths.some(x => x.name === name)) name = `${name.startsWith('the ') || schism ? '' : 'the '}${who.replace(/[aeiou]+$/, '')}ite faith`.replace(/^/, 'the ').replace('the the', 'the');
    const n = { id: st.faiths.length, name, born: st.year, civ: c.id, parent: schism ? f.id : -1, founder: who, cult, zeal: 0.45 + 0.55 * S.u(58, s.id), souls: pop, folk: false };
    st.faiths.push(n); s.faith = n.id;
    S.log('faith', 4, [c.id], s.id, schism ? `${who} of ${s.name} breaks with ${f.name} and preaches ${name}.` : `In ${s.name}, ${who} preaches ${name}. A new religion begins.`, [['Core value', CULTURE[k][cult[k] > 0 ? 1 : 0]], ['Unrest in the city', pct(s.unrest)], ['Zeal of the first followers', pct(n.zeal)]], `faith:${s.id}`, { faith: n.id });
  }
}

const WONDER = ['Great Granary', 'Hall of Elders', 'Sun Temple', 'Library', 'Observatory', 'Lighthouse', 'Colossus', 'Hanging Terraces', 'Great Canal', 'Citadel', 'Cathedral', 'Grand Bazaar', 'Academy', 'Botanic Garden', 'Opera', 'Crystal Pavilion', 'Tower', 'Spire'];
export function works(S: Sim, c: Civ) {
  const st = S.st, cap = st.towns[c.capital], l = st.langs[c.lang];
  if (c.happy > 58 && c.stab > 0.72 && c.pop > 1e5 && st.year - c.golden > 150 && S.u(60, c.id) < 0.02) {
    c.golden = st.year; S.log('culture', 3, [c.id], cap.id, `A golden age begins in ${c.name}.`, [['Happiness', `${Math.round(c.happy)} of 100`], ['Stability', pct(c.stab)], ['Income per head', c.wage.toFixed(1)]]);
  }
  const gold = st.year - c.golden < 60 && c.golden > 0;
  if (c.pop > 3e4 && c.mul.build > 1.3 && c.treasury > c.gdp * 0.05 && S.u(61, c.id) < 0.0035 * (1 + 8 * c.seat[4] + 6 * c.seat[2]) * (gold ? 3 : 1)) {
    const at = S.townsOf(c.id)[S.h(62, c.id) % c.towns], s = S.u(63, c.id) < 0.6 ? cap : at, e = clamp(Math.floor(c.era * 2 + S.u(64, c.id) * 4 - 1), 0, WONDER.length - 1);
    s.wonders++; c.treasury *= 0.5; c.legit = clamp(c.legit + 0.05);
    S.log('culture', 3, [c.id], s.id, `The ${WONDER[e]} of ${s.name} is completed under ${c.ruler.name}.`, [['Treasury', 'half of it spent'], ['Public works', `${pct(c.budget[2])} of the budget`], ['Temples', `${pct(c.budget[4])} of the budget`]], undefined, { wonder: e });
  }
  if (c.pop > 5000 && S.u(65, c.id) < 0.004 * (gold ? 4 : 1)) {
    const who = personName(l, S.h(66, c.id)), where = S.townsOf(c.id)[S.h(67, c.id) % c.towns].name, x = placeName(l, S.h(68, c.id));
    S.log('culture', gold ? 2 : 1, [c.id], cap.id, c.tech[TX.writing] ? S.pick(69, c.id, [`${who} completes the Lay of ${x}, an epic still copied in ${where}.`, `${who} founds a school of painting in ${where}.`, `The festival of ${x} becomes the great holiday of ${c.name}.`, `${who} compiles the Annals of ${x}.`, `The ${where} style of building spreads across ${c.name}.`]) : S.pick(69, c.id, [`The people of ${where} begin to hold the festival of ${x}.`, `Singers in ${where} carry the story of ${x} from hearth to hearth.`, `Carved stones are raised to ${x} near ${where}.`]), []);
  }
}
export { D };
