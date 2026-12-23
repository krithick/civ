/** Horses, iron, coal and oil: who has them, who needs them, who sells to whom, and what happens to those who run dry. */
import { TX } from './data.ts';
import { clamp, unit } from './dmath.ts';
import { D } from './planet.ts';
import { game, handsOn } from './game.ts';
import { TICKS } from './citydata.ts';
import { KINDS, U, builds, made as counted, mix, none } from './units.ts';
import type { Civ, Rel } from './state.ts';
import type { Sim } from './sim.ts';

export interface Resource {
  key: string; name: string; /** deposit it comes from */ dep: number; /** technology that starts to use it */ tech: string;
  /** what all the world's fields together give each year, for every person alive */ flow: number; price: number; color: string;
  /** crate of a governed town that adds to it */ good: string | null;
}
export const RES: Resource[] = [
  { key: 'horses', name: 'Horses', dep: D.HORSE, tech: 'riding', flow: 3.4e-4, price: 5, color: '#c98f0e', good: null },
  { key: 'iron', name: 'Iron', dep: D.IRON, tech: 'iron', flow: 3.5e-5, price: 14, color: '#c8706a', good: 'ore' },
  { key: 'coal', name: 'Coal', dep: D.COAL, tech: 'steam', flow: 3.4e-5, price: 9, color: '#8f8593', good: 'coal' },
  { key: 'oil', name: 'Oil', dep: D.OIL, tech: 'engine', flow: 1.02e-4, price: 16, color: '#6f8dea', good: 'oil' },
];
export const NR = RES.length, R = { HORSE: 0, IRON: 1, COAL: 2, OIL: 3 };
/** Taken from the store to build one of each kind: horses, iron, coal, oil. */
const BUILD: Record<number, number[]> = { [U.cavalry]: [1, 0, 0, 0], [U.guns]: [0, 1, 0.3, 0], [U.tanks]: [0, 3, 1, 1], [U.planes]: [0, 1.5, 0.5, 1.5], [U.flak]: [0, 1.5, 0.4, 0], [U.missiles]: [0, 1, 0.2, 3], [U.warships]: [0, 40, 20, 0] };
/** Burnt by one of each kind in a year. Old warships run on coal, newer ones on oil. */
const FUEL: Record<number, number[]> = { [U.cavalry]: [0.08, 0, 0, 0], [U.tanks]: [0, 0, 0, 2], [U.planes]: [0, 0, 0, 3], [U.flak]: [0, 0, 0, 0.4] };
const ship = (c: Civ) => (c.tech[TX.engine] ? [0, 0, 0, 20] : [0, 0, 25, 0]);
/** What people and their industry use in a year, each. */
const civil = (c: Civ, r: number): number => (r === R.OIL ? (c.tech[TX.engine] ? 5.5e-5 : 0) : r === R.COAL ? (c.tech[TX.steam] ? (c.tech[TX.engine] ? 2.6e-5 : 4.4e-5) : 0) : r === R.IRON ? (c.tech[TX.iron] ? (c.tech[TX.steam] ? 1.6e-5 : 0.6e-5) : 0) : 0);

/** A realm's books for one year, by resource: dug at home, needed, bought, sold. */
export type Ledger = [made: number, need: number, bought: number, sold: number];
/** from, to, resource, amount */
export type Deal4 = [number, number, number, number];

/** How much each field gives. Rich and poor ones differ, but not from year to year. */
export function yields(S: Sim, cell: number, r: number, worked: number): number { return ((RES[r].flow * S.st.world.pop) / Math.max(6, worked)) * (0.55 + 0.9 * unit(S.cfg.seed, 58, cell)); }
const which = new Map(RES.map((q, r) => [q.dep, r]));
/** Every field in use: cell, resource, owner. */
export function fields(S: Sim): [number, number, number][] { const o: [number, number, number][] = []; for (const t of S.live()) { const c = S.st.civs[t.civ]; for (const i of t.cells) { const r = which.get(S.st.dep[i]); if (r !== undefined && c.tech[TX[RES[r].tech]]) o.push([i, r, t.civ]); } } return o; }

/** Can one sell to the other this year? */
export function open(S: Sim, a: Civ, b: Civ, q: Rel | undefined): boolean {
  if (!q?.met || q.war || !(q.trade || q.ally)) return false; const g = game(S), sa = g.seats[a.id], sb = g.seats[b.id]; if (sa?.ban?.includes(b.id) || sb?.ban?.includes(a.id)) return false; if (!handsOn(S, a.id) && q.view < -35) return false;
  if (q.border > 0) return true; const shut = (c: Civ) => { let n = 0, k = 0; for (const t of S.townsOf(c.id)) if (t.coastal) { n++; if (g.closed.includes(t.id)) k++; } return n === 0 || k >= n; }; return !shut(a) && !shut(b); // by sea, unless every harbour is blockaded
}

/** One year of digging, selling and burning. */
export function supply(S: Sim) {
  const st = S.st, g = game(S), n = st.civs.length, made = Array.from({ length: n }, () => [0, 0, 0, 0]), F = fields(S), worked = [0, 0, 0, 0]; for (const [, r] of F) worked[r]++;
  const boost = new Map<number, number[]>(); for (const c of st.gov?.cities ?? []) boost.set(c.town, RES.map((q, r) => (q.good && c.dug ? clamp(c.dug[r] / (TICKS * 2.5)) : 0)));
  for (const [cell, r, c] of F) made[c][r] += yields(S, cell, r, worked[r]) * (1 + (boost.get(st.owner[cell])?.[r] ?? 0)); for (const c of st.gov?.cities ?? []) if (c.dug) c.dug = [0, 0, 0, 0];
  const need = Array.from({ length: n }, () => [0, 0, 0, 0]), burn = Array.from({ length: n }, () => [0, 0, 0, 0]), units = st.civs.map(() => none()); for (const f of g.forces) if (f.u) for (let k = 0; k < KINDS; k++) units[f.civ][k] += f.u[k];
  for (const c of st.civs) { if (!c.alive) continue; const s = g.seats[c.id], u = units[c.id]; for (let k = 0; k < KINDS; k++) { const run = k === U.warships ? ship(c) : FUEL[k]; if (run) for (let r = 0; r < NR; r++) burn[c.id][r] += (u[k] + 0.15 * (s.park?.[k] ?? 0)) * run[r]; } const m = mix(c, S.townsOf(c.id).some(t => t.coastal), none()); for (let r = 0; r < NR; r++) { need[c.id][r] = burn[c.id][r] + c.pop * civil(c, r); for (let k = 0; k < KINDS; k++) if (BUILD[k]) need[c.id][r] += counted(k, c.pop * 0.0011 * m[k]) * BUILD[k][r]; } }
  // --- the market: whoever has more than they need sells to those they have a treaty with
  const have = st.civs.map(c => (c.alive ? RES.map((_, r) => (g.seats[c.id].ore?.[r] ?? 0) + made[c.id][r]) : [0, 0, 0, 0])), bought = Array.from({ length: n }, () => [0, 0, 0, 0]), sold = Array.from({ length: n }, () => [0, 0, 0, 0]), deals: Deal4[] = [], order = st.civs.filter(c => c.alive); const turn = order.length ? st.year % order.length : 0;
  // in rounds, so that the largest buyer cannot empty the market before the others have had a share
  const spent = new Float64Array(n); for (const aim of [0.55, 1, 1.5]) for (let r = 0; r < NR; r++) for (let q = 0; q < order.length; q++) {
    const c = order[(q + turn) % order.length]; let lack = need[c.id][r] * aim - have[c.id][r]; if (lack <= 0 || need[c.id][r] <= 0) continue; const purse = Math.max(0, (c.treasury + spent[c.id]) * 0.3 - spent[c.id]); let paid = 0;
    const from = S.rels(c.id).filter(x => x.met && !x.war).map(x => ({ x, o: st.civs[x.a === c.id ? x.b : x.a] })).filter(z => z.o.alive && !bought[z.o.id][r] && have[z.o.id][r] > need[z.o.id][r] * 1.15).sort((a, b) => +!!b.x.ally - +!!a.x.ally || b.x.view - a.x.view || a.o.id - b.o.id);
    for (const { x, o } of from) { if (lack <= 0 || paid >= purse) break; if (!open(S, o, c, x)) continue; const each = RES[r].price * Math.max(1, o.wage) * (1 + 0.6 * clamp(lack / Math.max(1, need[c.id][r] * 1.5))), amount = Math.min(lack, have[o.id][r] - need[o.id][r] * 1.15, (purse - paid) / each); if (!(amount > 0)) continue; have[o.id][r] -= amount; have[c.id][r] += amount; bought[c.id][r] += amount; sold[o.id][r] += amount; lack -= amount; paid += amount * each; o.treasury += amount * each; const old = deals.find(d => d[0] === o.id && d[1] === c.id && d[2] === r); if (old) old[3] += Math.round(amount); else deals.push([o.id, c.id, r, Math.round(amount)]); }
    c.treasury -= paid; spent[c.id] += paid;
  }
  // --- machines drink first, then industry; what is left builds more
  for (const c of st.civs) {
    if (!c.alive) continue; const s = g.seats[c.id], h = have[c.id], b = burn[c.id], lit = c.tech[TX.engine] ? R.OIL : R.COAL; s.fuel = b[lit] > 0 ? clamp(h[lit] / b[lit]) : 1; let short = 0; for (let r = 0; r < NR; r++) { h[r] -= Math.min(h[r], b[r]); const want = c.pop * civil(c, r), got = Math.min(h[r], want); h[r] -= got; if (want > 0) short += (1 - got / want) * [0, 0.2, 0.3, 0.5][r]; h[r] = Math.min(h[r], Math.max(need[c.id][r] * 4, made[c.id][r] * 3)); }
    const was = c.short ?? 0; c.short = was + (short - was) * 0.35; s.ore = h; s.books = RES.map((_, r): Ledger => [Math.round(made[c.id][r]), Math.round(need[c.id][r]), Math.round(bought[c.id][r]), Math.round(sold[c.id][r])]);
    if (s.fuel < 0.5 && b[lit] > 20 && !((s.dry ?? -99) > st.year - 12)) { s.dry = st.year; S.log('economy', c.pop > 4e7 ? 3 : c.pop > 1e7 ? 2 : 1, [c.id], c.capital, `${c.name} runs short of ${RES[lit].name.toLowerCase()}. Its machines stand idle.`, [['Fuel in hand', `${Math.round(s.fuel * 100)}% of what they burn`], ['From its own fields', String(Math.round(made[c.id][lit]))], ['Bought', String(Math.round(bought[c.id][lit]))]]); }
  }
  g.deals = deals;
}
/** How much of each kind the store can still build, 0 to 1. */
export function able(c: Civ, ore: number[] | undefined, plan: number[]): number[] { const want = [0, 0, 0, 0]; for (let k = 0; k < KINDS; k++) if (BUILD[k] && builds(c, k)) for (let r = 0; r < NR; r++) want[r] += plan[k] * BUILD[k][r]; return plan.map((_, k) => { let f = 1; if (BUILD[k]) for (let r = 0; r < NR; r++) if (BUILD[k][r] > 0 && want[r] > 0) f = Math.min(f, clamp((ore?.[r] ?? 0) / want[r])); return f; }); }
export function spend(ore: number[], k: number, n: number) { const b = BUILD[k]; if (b) for (let r = 0; r < NR; r++) ore[r] = Math.max(0, ore[r] - n * b[r]); }
export const thirsty = (k: number) => k === U.tanks || k === U.planes || k === U.warships;

/** Share of its need a realm covers by itself and by buying. */
export function cover(b: Ledger | undefined): number { return !b || b[1] <= 0 ? 1 : clamp((b[0] + b[2]) / b[1]); }
/** How badly one realm wants what another has, and what that is. */
export function lust(S: Sim, c: Civ, o: Civ): { r: number; v: number } { const g = game(S), a = g.seats[c.id]?.books, b = g.seats[o.id]?.books; let r = -1, v = 0; if (a && b) for (let q = 0; q < NR; q++) { const miss = 1 - cover(a[q]), x = miss * clamp(b[q][0] / Math.max(1, a[q][1])) * [0.5, 0.7, 0.7, 1.2][q]; if (x > v) { v = x; r = q; } } return { r, v }; }
export const holds = (S: Sim, cells: number[], r: number): boolean => r >= 0 && cells.some(i => S.st.dep[i] === RES[r].dep);
