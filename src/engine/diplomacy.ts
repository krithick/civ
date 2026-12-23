/** Contact, treaties, war and conquest. */
import { RES, lust } from './supply.ts';
import { clamp, exp, pow, sqrt } from './dmath.ts';
import { B } from './planet.ts';
import { GOVS, L, TX } from './data.ts';
import type { Sim } from './sim.ts';
import type { Civ, Rel, Settlement } from './state.ts';
import { popOf } from './economy.ts';
import { smite } from './city.ts';
import { aggregate, crown, gap } from './society.ts';

const pct = (x: number) => `${Math.round(x * 100)}%`;
export const might = (S: Sim, c: Civ) => pow(c.army + 1, 0.92) * c.mul.mil * S.gov(c).mil * [0.6, 0.85, 1.35][c.laws[L.ARMY]] * (0.75 + 0.35 * c.legit) * (0.85 + 0.3 * c.ruler.traits[0]) * (1 - 0.45 * c.weary);

export function diplomacy(S: Sim) {
  const st = S.st, y = st.year;
  // Shared borders, measured in trade links that cross them.
  for (const k in st.rels) { const r = st.rels[k]; r.border = 0; }
  for (const r of st.routes) {
    if (!r.live) continue; const a = st.towns[r.a], b = st.towns[r.b]; if (a.civ === b.civ || !a.alive || !b.alive) continue;
    const q = S.rel(a.civ, b.civ); q.border++;
    if (!q.met) {
      q.met = y; q.view = 8 + 20 * (S.u(70, a.civ, b.civ) - 0.5);
      if (st.civs[a.civ].pop + st.civs[b.civ].pop > 3000) S.log('pact', 2, [a.civ, b.civ], a.id, `${st.civs[a.civ].name} and ${st.civs[b.civ].name} make first contact ${r.sea ? 'across the sea' : 'overland'}, between ${a.name} and ${b.name}.`, [['Route', r.sea ? 'by sea' : 'by land'], ['Travel cost', r.cost.toFixed(1)]]);
    }
  }
  for (const k in st.rels) {
    const r = st.rels[k], a = st.civs[r.a], b = st.civs[r.b];
    if (!a.alive || !b.alive) { S.drop(r); continue; }
    if (!r.met) continue;
    r.flow *= 0.75;
    if (r.war) { if (!st.game) wage(S, r, a, b); else r.view = clamp(r.view - 1.5, -100, 100); continue; }
    const ga = S.gov(a), gb = S.gov(b), alike = 1 - gap(a.cult, b.cult), faith = a.faith === b.faith && !st.faiths[a.faith].folk ? 14 : a.laws[L.FAITH] === 1 && b.laws[L.FAITH] === 1 ? -14 : 0;
    const tradeGain = 60 * clamp(r.flow / (0.02 * Math.min(a.gdp, b.gdp) + 1)), ma = might(S, a), mb = might(S, b), fear = clamp(Math.max(ma, mb) / (ma + mb + 1) - 0.6, 0, 0.4) * 40;
    const target = 34 * (alike - 0.62) + faith + 0.45 * tradeGain - 4.2 * Math.min(5, r.border) * (0.8 + 0.4 * (a.density + b.density)) - fear - 16 * Math.abs(ga.free - gb.free) * clamp(a.school + b.school) + (ga.free > 0.7 && gb.free > 0.7 ? 14 : 0) + (r.ally ? 10 : 0) - 6 * (a.cult[0] + b.cult[0]);
    r.view = clamp(r.view + (target - r.view) * 0.05 + 3 * (S.u(71, r.a, r.b) - 0.5), -100, 100);

    if (st.game) { if (r.ally && r.view < -25) r.ally = 0; continue; } // rulers make their own treaties
    if (!r.trade && r.view > 6 && r.flow > 5 && a.laws[L.TRADE] && b.laws[L.TRADE] && a.tech[TX.writing] && b.tech[TX.writing] && S.u(72, r.a, r.b) < 0.05) {
      r.trade = y; S.log('pact', 1, [a.id, b.id], a.capital, `${a.name} and ${b.name} sign a trade pact.`, [['Mutual opinion', r.view.toFixed(0)], ['Yearly trade', S.num(r.flow)]], `trade:${a.id}:${b.id}`);
    } else if (r.trade && r.view < -22) r.trade = 0;
    const foe = st.civs.find(o => o.alive && o.id !== a.id && o.id !== b.id && S.peek(a.id, o.id)?.met && S.peek(b.id, o.id)?.met && (S.peek(a.id, o.id)!.view < -15 && S.peek(b.id, o.id)!.view < -15));
    if (!r.ally && r.view > (foe ? 14 : 34) && a.pop > 2e4 && b.pop > 2e4 && S.u(73, r.a, r.b) < 0.035 && !S.blocked(`ally:${a.id}:${b.id}`)) {
      r.ally = y; S.log('pact', 3, [a.id, b.id], a.capital, `${a.name} and ${b.name} swear an alliance${foe ? ` against ${foe.name}` : ''}.`, [['Mutual opinion', r.view.toFixed(0)], ['Shared rival', foe ? foe.name : 'none'], ['Cultural likeness', pct(clamp(alike))]], `ally:${a.id}:${b.id}`);
    } else if (r.ally && y - r.ally > 25 && r.view > 38 && S.u(84, r.a, r.b) < 0.012 * clamp(1.6 - gap(a.cult, b.cult) * 4, 0, 1.5) && Math.min(a.towns, b.towns) <= 4 && !S.blocked(`union:${a.id}:${b.id}`)) {
      union(S, r, a, b); continue;
    } else if (r.ally && r.view < 0) { r.ally = 0; S.log('pact', 2, [a.id, b.id], a.capital, `The alliance between ${a.name} and ${b.name} lapses.`, [['Mutual opinion', r.view.toFixed(0)]]); }

    if (r.view < -14 && r.border && !r.ally && y > r.truce) {
      const [x, d, mx, md] = ma >= mb ? [a, b, ma, mb] : [b, a, mb, ma], odds = mx / (mx + md), nukes = a.tech[TX.fission] && b.tech[TX.fission];
      const p = 0.055 * S.cfg.conflict * clamp((-r.view - 8) / 45) * clamp((odds - 0.47) * 4, 0.1, 1.3) * (0.5 + x.ruler.traits[0]) * (1 + 0.6 * x.cult[0]) * (1 - 0.7 * x.weary) * (x.gov === 6 && d.gov === 6 ? 0.05 : 1) * (nukes ? 0.04 : 1) * (S.atWar(x.id) ? 0.3 : 1);
      if (S.u(74, r.a, r.b) < p) declare(S, r, x, d, odds);
    }
  }
}

export function declare(S: Sim, r: Rel, x: Civ, d: Civ, odds: number, forced = false) {
  const st = S.st, key = `war:${Math.min(x.id, d.id)}:${Math.max(x.id, d.id)}`;
  if (!forced && S.blocked(key)) { r.view += 12; return; }
  const holy = x.faith !== d.faith && x.laws[L.FAITH] === 1 && !st.faiths[x.faith].folk, hungry = x.density > 0.72;
  const want = S.cfg.supply ? lust(S, x, d) : null;
  r.cause = want && want.v > 0.22 ? RES[want.r].name.toLowerCase() : holy ? 'faith' : hungry ? 'land' : r.taken ? 'old losses' : x.ruler.traits[0] > 0.6 ? 'glory' : 'the border';
  r.war = st.year; r.wars++; r.score = 0; r.trade = 0; r.ally = 0; r.view = Math.min(r.view, -45);
  S.log('war', x.pop + d.pop > 2e6 ? 4 : 3, [x.id, d.id], x.capital, `${x.name} goes to war with ${d.name} over ${r.cause}.`,
    [['Opinion of each other', r.view.toFixed(0)], ['Balance of force', `${pct(odds)} to ${pct(1 - odds)}`], ['Crowding at home', `${pct(x.density)} of capacity`], [`Ambition of ${x.ruler.name}`, pct(x.ruler.traits[0])]], key, { attacker: x.id });
  if (st.game) return; // allies answer for themselves
  for (const o of st.civs) {
    if (!o.alive || o === x || o === d) continue; const q = S.peek(o.id, d.id), z = S.peek(o.id, x.id);
    if (q?.ally && z?.met && !z.war && !z.ally && S.u(75, o.id, d.id) < 0.6) { z.war = st.year; z.wars++; z.score = 0; z.trade = 0; z.view = -50; z.cause = `its alliance with ${d.name}`; S.log('war', 3, [o.id, x.id], o.capital, `${o.name} honours its alliance with ${d.name} and marches against ${x.name}.`, [['Alliance since', `year ${q.ally}`]], `war:${Math.min(o.id, x.id)}:${Math.max(o.id, x.id)}`); }
  }
}

/** One campaigning season. */
function wage(S: Sim, r: Rel, a: Civ, b: Civ) {
  const st = S.st, y = st.year, len = y - r.war, pa = might(S, a) / Math.max(1, S.wars(a.id)), pb = might(S, b) / Math.max(1, S.wars(b.id));
  const fronts: [Settlement, Settlement][] = [];
  for (const t of S.townsOf(a.id)) for (const id of t.routes) { const q = st.routes[id]; if (!q.live) continue; const o = st.towns[q.a === t.id ? q.b : q.a]; if (o.alive && o.civ === b.id) fronts.push([t, o]); }
  const cas = 0.012 * (0.6 + 0.4 * Math.min(1, Math.min(pa, pb) / Math.max(pa, pb, 1)) * 2) * (a.mul.mil > 6 ? 1.6 : 1);
  a.weary = clamp(a.weary + 0.03 + (pb / (pa + pb + 1)) * 0.05); b.weary = clamp(b.weary + 0.03 + (pa / (pa + pb + 1)) * 0.05);
  if (fronts.length) {
    const n = Math.min(3, 1 + Math.floor(fronts.length / 5));
    for (let k = 0; k < n; k++) {
      const [ta, tb] = fronts[S.h(76, r.a, r.b * 8 + k) % fronts.length]; if (ta.civ !== a.id || tb.civ !== b.id) continue;
      const push = S.u(77, r.a, r.b * 8 + k) < pa / (pa + pb), atk = push ? ta : tb, def = push ? tb : ta, fa = push ? pa : pb, fd = push ? pb : pa;
      const hill = 1 + S.planet.elev[def.cell] * 0.8, hold = fd * (1 + 0.7 * def.walls) * hill * (def.id === (push ? b : a).capital ? 1.25 : 1), win = pow(fa, 1.7) / (pow(fa, 1.7) + pow(hold, 1.7));
      ta.adults *= 1 - cas * (0.5 + S.u(78, ta.id)); tb.adults *= 1 - cas * (0.5 + S.u(79, tb.id)); def.infra *= 0.94; def.stock[0] *= 0.85;
      if (S.u(80, r.a, r.b * 8 + k) < 0.62 * win) { capture(S, def, atk, push ? a : b, push ? b : a, r); r.score += push ? 1 : -1; if (!a.alive || !b.alive) return; }
    }
  }
  // --- peace
  const tired = Math.max(a.weary, b.weary), p = 0.03 + 0.4 * Math.max(0, tired - 0.35) + (fronts.length ? 0 : 0.35) + 0.05 * Math.max(0, len - 6) + 0.05 * Math.abs(r.score);
  if (len > 1 && S.u(81, r.a, r.b) < p) peace(S, r);
}

export function peace(S: Sim, r: Rel) {
  const st = S.st, y = st.year, a = st.civs[r.a], b = st.civs[r.b], len = Math.max(1, y - r.war), w = r.score > 0 ? a : b, l = r.score > 0 ? b : a, n = Math.abs(r.score);
  r.war = 0; r.truce = y + 14 + Math.floor(16 * S.u(82, r.a, r.b)); r.view = -25; r.taken = n;
  if (n) { const pay = Math.min(l.treasury * 0.5, l.gdp * 0.05); l.treasury -= pay; w.treasury += pay; w.legit = clamp(w.legit + 0.06); l.legit = clamp(l.legit - 0.1); }
  S.log('peace', n > 2 ? 4 : 2, [a.id, b.id], w.capital, n ? `Peace after ${len} year${len > 1 ? 's' : ''}. ${w.name} keeps ${n} settlement${n > 1 ? 's' : ''} taken from ${l.name}.` : `${a.name} and ${b.name} make peace after ${len} year${len > 1 ? 's' : ''}. No land changes hands.`, [['War weariness', `${a.name} ${pct(a.weary)}, ${b.name} ${pct(b.weary)}`], ['Settlements gained', String(n)]]);
  r.score = 0;
}

/** A small ally joins its larger partner by consent. */
function union(S: Sim, r: Rel, a: Civ, b: Civ) {
  const [big, small] = a.pop >= b.pop ? [a, b] : [b, a], ts = S.townsOf(small.id), seat = small.capital;
  for (const t of ts) t.civ = big.id; big.treasury += small.treasury; small.alive = false; small.end = S.st.year; S.dirty(); S.drop(r); aggregate(S, big, S.townsOf(big.id));
  S.log('pact', small.peak > 1e6 ? 4 : 3, [big.id, small.id], seat, `${small.name} joins ${big.name} in a peaceful union after ${S.st.year - r.ally} years of alliance.`, [['Mutual opinion', r.view.toFixed(0)], ['Cultural likeness', pct(1 - gap(a.cult, b.cult))], ['Settlements joining', String(ts.length)]], `union:${a.id}:${b.id}`);
}

export function capture(S: Sim, t: Settlement, from: Settlement, w: Civ, l: Civ, r: Rel) {
  const own = S.cityOf(t.id); if (own) smite(S, own, 'sack', 0.5 + 0.5 * S.u(85, t.id));
  const st = S.st, was = popOf(t); t.kids *= 0.95; t.adults *= 0.9; t.elders *= 0.93; t.infra *= 0.75; t.walls *= 0.4;
  t.civ = w.id; t.conquered = st.year; t.unrest = clamp(t.unrest + 0.25); w.treasury += t.gdp * 0.15; S.dirty();
  const left = S.townsOf(l.id);
  if (!left.length) {
    l.alive = false; l.end = st.year; r.war = 0;
    S.log('fall', l.peak > 1e6 ? 5 : 4, [l.id, w.id], t.id, `${t.name} falls and ${l.name} is no more. It lasted ${l.end - l.born} years.`, [['Conquered by', w.name], ['Greatest population', S.num(l.peak)], ['Stress index at the end', l.psi.toFixed(2)]]);
    return;
  }
  const cap = l.capital === t.id;
  if (cap) { const n = left.reduce((x, s) => (popOf(s) > popOf(x) ? s : x)); l.capital = n.id; l.legit = clamp(l.legit - 0.2); l.psi += 0.2; }
  if (cap || was > 1e5 || S.u(83, t.id) < 0.25) S.log('war', cap ? 4 : 2, [w.id, l.id], t.id, cap ? `${w.name} storms ${t.name}, capital of ${l.name}. The court flees to ${st.towns[l.capital].name}.` : `${w.name} takes ${t.name} from ${l.name}${from.id === t.id ? '' : `, marching from ${from.name}`}.`, [['Population taken', S.num(was)], ['Walls', pct(t.walls / 0.4)], ['Force ratio', `${(might(S, w) / Math.max(1, might(S, l))).toFixed(1)} to 1`]], `war:${Math.min(w.id, l.id)}:${Math.max(w.id, l.id)}`);
  aggregate(S, l, left); aggregate(S, w, S.townsOf(w.id));
}
export { B, GOVS, exp, sqrt, crown };
