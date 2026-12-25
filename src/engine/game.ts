/**
 * The shared game. Every civilization has a ruler, a person or an AI, and both act only through obey().
 * An order that its author may not give is refused here, by every copy of the world alike, so a changed page cannot do what the rules forbid. When an order was given is still the word of whoever gave it.
 * Present only in worlds made for play; other worlds never gain `state.game` and replay as before.
 */
import { DOWRY, FIRST, TRUCE, advance, sheltered } from './ages.ts';
import { retech } from './society.ts';
import { clamp, pow, sqrt } from './dmath.ts';
import { ERAS, GOVS, L, LAWS, TECHS, TX } from './data.ts';
import { TICKS } from './citydata.ts';
import { popOf } from './economy.ts';
import * as dip from './diplomacy.ts';
import * as soc from './society.ts';
import type { Sim } from './sim.ts';
import type { Civ, Rel, Settlement } from './state.ts';
import { answers, reign } from './rulers.ts';
import { smite } from './city.ts';
import { KINDS, SUPPORT, U, UNITS, against, join, made, mix, move, none, room, seaWorth, siegeWorth, spare, thin, wear, worth } from './units.ts';
import { able, lust, spend, supply } from './supply.ts';
import type { Deal4, Ledger } from './supply.ts';

export interface Seat { /** player id, empty for an AI */ p: string; since: number; /** year of the last order from a person */ last: number; /** 0 never, 1 after a long silence, 2 always: an AI minds the realm */ regent: number; /** how far this ruler trusts others, -1..1 */ trust: Record<string, number>; levy: Record<string, number>; fell: number; /** soldiers the realm's armoury can still arm */ arms?: number; /** tanks, planes and the rest that wait in reserve, by kind */ park?: number[]; /** horses, iron, coal and oil in store, and last year's books */ ore?: number[]; books?: Ledger[]; /** share of the fuel its machines need, 0 to 1, and when it last ran dry */ fuel?: number; dry?: number; /** realms it refuses to sell to or buy from */ ban?: number[]; /** the year it entered each age */ aged?: number[] }
/** Men on the march, ships at sea, or both. One ship stands for a squadron that carries a thousand men or more. */
export interface Force { id: number; civ: number; men: number; ships: number; cell: number; path: number[]; prog: number; goal: number; ready: number; home: number; name: string; grit: number; siege: number; full: number; /** soldiers in it who carry real weapons */ kit?: number; /** archers, tanks, planes and so on that go with it, by kind */ u?: number[]; /** tick of its last air strike */ flew?: number }
export type Deal = 'trade' | 'ally' | 'peace' | 'tribute' | 'call';
export interface Offer { id: number; from: number; to: number; kind: Deal; n: number; y: number; k: number; about: number }
export interface Game { seats: Seat[]; forces: Force[]; offers: Offer[]; next: number; score: number[][]; crowns: string[]; closed: number[]; /** resources that changed hands last year */ deals?: Deal4[] }

export const seat = (): Seat => ({ p: '', since: 0, last: 0, regent: 1, trust: {}, levy: {}, fell: 0 });
/** Share of a force that is properly armed, and what that is worth in a fight. */
export const armed = (f: Force) => (f.kit ? clamp(f.kit / Math.max(1, f.men)) : 0);
const edge = (f: Force) => (f.kit ? 1 + 0.5 * armed(f) : 1);
/** Hand out weapons from the armoury. */
function equip(S: Sim, f: Force) { const s = game(S).seats[f.civ]; if (!S.cfg.arms || !s?.arms || f.men < 1) return; const n = Math.min(s.arms, Math.max(0, f.men - (f.kit ?? 0))); s.arms -= n; f.kit = (f.kit ?? 0) + n; }
export function begin(S: Sim) { if (S.cfg.ages) for (const c of S.st.civs) { for (const k of FIRST) c.tech[TX[k]] = 1; retech(c, true); c.era = 1; } // where ages are earned, all begin alike
  S.st.game = { seats: S.st.civs.map(seat), forces: [], offers: [], next: 1, score: [], crowns: [], closed: [] }; S.st.gov ??= { sub: 0, done: 0, cities: [], lanes: [] }; if (S.cfg.arms) for (const c of S.st.civs) S.st.game.seats[c.id].arms = c.tech[TX.copper] ? c.pop * 0.004 : 0; if (S.cfg.units) for (const c of S.st.civs) stock(S, c, c.pop * 0.005); }
/** Ordinary workshops all over a realm build a few of everything it knows. */
function stock(S: Sim, c: Civ, w: number) { const g = game(S), s = g.seats[c.id], foe = none(); for (const f of g.forces) if (f.u && foes(S, f.civ, c.id)) for (let k = 0; k < KINDS; k++) foe[k] += f.u[k]; let m = mix(c, S.townsOf(c.id).some(t => t.coastal), foe); if (S.cfg.supply && s.ore) { // build what the store allows; hands left idle turn to the rest
    const can = able(c, s.ore, m.map((x, k) => made(k, w * x))); m = mix(c, S.townsOf(c.id).some(t => t.coastal), foe, can); const again = able(c, s.ore, m.map((x, k) => made(k, w * x))); m = m.map((x, k) => x * again[k]); m.forEach((x, k) => spend(s.ore!, k, made(k, w * x))); } s.park ??= none(); for (let k = 0; k < KINDS; k++) s.park[k] = Math.min(Math.max(s.park[k], made(k, c.pop * 0.03)), s.park[k] + made(k, w * m[k])); }
export const atHome = (S: Sim, f: Force) => { const t = townAt(S, f.cell); return !f.path.length && !!t && friendly(S, f.civ, t.civ); };
/** Share the reserve out among the armies and fleets that stand in friendly towns. */
export function deploy(S: Sim, civ: number, keepBack = 0): number {
  const g = game(S), s = g.seats[civ]; if (!S.cfg.units || !s.park) return 0; const home = g.forces.filter(f => f.civ === civ && atHome(S, f)), land = home.filter(f => f.men >= 40), men = land.reduce((a, f) => a + f.men, 0), sea = home.filter(f => f.ships > 0).sort((a, b) => b.ships - a.ships || a.id - b.id)[0]; let n = 0;
  const have = s.park.map((x, k) => (k === U.missiles ? 0 : k === U.flak ? x * (1 - keepBack) : x)); if (sea) n += move(s.park, (sea.u ??= none()), U.warships, have[U.warships]); have[U.warships] = 0;
  for (const f of land) { const part = f.men / men, want = worth(have) * part, fit = want > 0 ? Math.min(1, spare(f) / want) : 0; if (fit > 0) for (let k = 0; k < KINDS; k++) n += move(s.park, (f.u ??= none()), k, have[k] * part * fit); } return n;
}
export const game = (S: Sim): Game => S.st.game!;
export const personOf = (S: Sim, c: number): string => S.st.game?.seats[c]?.p ?? '';
/** Is this realm in a person's own hands right now? */
export const handsOn = (S: Sim, c: number): boolean => { const s = S.st.game?.seats[c]; return !!s?.p && !(s.regent === 2 || (s.regent === 1 && S.st.year - s.last > 30)); };
export const trust = (S: Sim, who: number, of: number): number => game(S).seats[who]?.trust[of] ?? 0;
export function lean(S: Sim, who: number, of: number, by: number) { const t = game(S).seats[who]?.trust; if (t) t[of] = clamp((t[of] ?? 0) + by, -1, 1); }

// ------------------------------------------------------------------- strength
/** Fighting worth of one soldier. */
export const quality = (S: Sim, c: Civ) => c.mul.mil * S.gov(c).mil * [0.7, 0.85, 1.3][c.laws[L.ARMY]] * (0.75 + 0.35 * c.legit) * (0.85 + 0.3 * c.ruler.traits[0]) * (1 - 0.4 * c.weary);
export const garrison = (s: Settlement) => s.adults * (s.arms * 0.4 + 0.009);
const convoy = (c: Civ) => c.fleet ?? 1;
export const shipCap = (c: Civ) => 1000 * (1 + 0.25 * c.mul.sail) * convoy(c);
export const forcesOf = (S: Sim, c: number): Force[] => game(S).forces.filter(f => f.civ === c);
/** The strength of every realm at once. Adds up in the same order as `power`, so both give the same number to the last bit. */
export function powers(S: Sim): Float64Array { const m = new Float64Array(S.st.civs.length); for (const c of S.st.civs) if (c.alive) for (const s of S.townsOf(c.id)) m[c.id] += garrison(s) * 0.5; for (const f of game(S).forces) m[f.civ] += f.men + f.ships * 250 * convoy(S.st.civs[f.civ]) + (f.kit ? 0.5 * Math.min(f.kit, f.men) : 0) + (f.u ? worth(f.u) + 0.36 * seaWorth(f.u) : 0); for (const c of S.st.civs) if (c.alive) m[c.id] = (m[c.id] + 1) * quality(S, c); return m; }
export function power(S: Sim, c: Civ): number { let m = 0; for (const s of S.townsOf(c.id)) m += garrison(s) * 0.5; for (const f of game(S).forces) if (f.civ === c.id) m += f.men + f.ships * 250 * convoy(c) + (f.kit ? 0.5 * Math.min(f.kit, f.men) : 0) + (f.u ? worth(f.u) + 0.36 * seaWorth(f.u) : 0); return (m + 1) * quality(S, c); }
export const wall = (S: Sim, s: Settlement) => 1 + 0.9 * s.walls + S.planet.elev[s.cell] * 0.7 + (S.st.civs[s.civ].capital === s.id ? 0.25 : 0);
export const levyMax = (S: Sim, s: Settlement) => (S.st.year - (game(S).seats[s.civ].levy[s.id] ?? -99) < 3 ? 0 : Math.floor(s.adults * 0.045));
export const menCost = (c: Civ, n: number) => n * 0.35 * Math.max(1, c.wage), shipCost = (c: Civ, n: number) => n * 700 * sqrt(Math.max(1, c.wage)) * (1 + 0.4 * c.mul.sail) * convoy(c);
/** What each year in the field costs. */
export const keep = (c: Civ, f: Force) => (f.men * 0.3 + f.ships * 130 * convoy(c) + (f.u ? 0.18 * worth(f.u) + f.u[U.warships] * 400 : 0)) * Math.max(1, c.wage);
const ORD = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'], pct = (x: number) => `${Math.round(x * 100)}%`;
const label = (S: Sim, c: number, sea: boolean) => { const used = new Set(forcesOf(S, c).map(f => f.name)); for (const o of ORD) { const n = `${o} ${sea ? 'Fleet' : 'Army'}`; if (!used.has(n)) return n; } return sea ? 'Fleet' : 'Army'; };
export function muster(S: Sim, civ: number, cell: number, men: number, ships: number, home: number, ready = 0): Force { const g = game(S), f: Force = { id: g.next++, civ, men, ships, cell, path: [], prog: 0, goal: -1, ready, home, name: label(S, civ, ships > 0 && men < 1), grit: 1, siege: 0, full: men }; g.forces.push(f); return f; }

// ------------------------------------------------------------------- orders
type A = (number | string)[];
const warKey = (r: Rel) => `war:${r.a}:${r.b}`;
/** Whether a realm can found a town on this land: from where and at what price, or why not. */
export function plan(S: Sim, c: Civ, cell: number, saving = false): { from: Settlement; bill: number } | string {
  if (!S.planet.land[cell] || S.st.owner[cell] >= 0) return 'Choose empty land.'; const from = near(S, cell, q => q.civ === c.id && popOf(q) > 2500); if (!from) return 'No settlement has people to spare.'; const w = S.way(from.cell, cell, c.mul.sail >= 1 ? 2 : 0, c); if (!w || w.cost > 11 + 5 * c.mul.sail) return 'Too far for your people to settle.'; const bill = 260 * Math.max(1, c.wage) * (1 + w.cost * 0.12); if (!saving && c.treasury < bill) return `The treasury is short by ${S.num(bill - c.treasury)}.`; if (S.site(cell) < 0.35) return 'Nothing would grow there.'; return { from, bill };
}
/** Good empty land for the next town and what the settlers cost, whether or not the realm can pay yet. */
export function haven(S: Sim, c: Civ): { cell: number; bill: number } | null {
  const ts = S.townsOf(c.id), all = S.live(), o: [number, number][] = []; for (let i = 0; i < S.planet.n; i++) { if (!S.planet.land[i] || S.st.owner[i] >= 0) continue; let d = 9; for (const t of ts) d = Math.min(d, S.dist(t.cell, i)); if (d > S.cell * 9) continue; const v = S.site(i) + (S.planet.coast[i] ? 0.1 : 0) - (d / S.cell) * 0.05; if (v > 0.45 && !all.some(t => S.dist(t.cell, i) < S.cell * 2.4)) o.push([v, i]); }
  o.sort((a, b) => b[0] - a[0] || a[1] - b[1]); for (const [, i] of o.slice(0, 12)) { const q = plan(S, c, i, true); if (typeof q !== 'string') return { cell: i, bill: Math.ceil(q.bill) }; } return null;
}
/** Carry out one ruler's order. Returns why not, or null when it is done. */
export function obey(S: Sim, p: string, civ: number, a: A): string | null {
  const st = S.st, g = game(S), c = st.civs[civ], s = g.seats[civ], op = a[0], v = a.slice(1).map(Number), y = st.year; if (!c || !s) return 'There is no such civilization.';
  if (op === 'claim') { if (!p || p.length > 80) return 'Sign in to take a throne.'; if (!c.alive) return `${c.name} is gone.`; if (s.p === `~${p}`) s.p = p; /* a guest who has since been let in keeps their throne */ if (s.p) return s.p === p ? null : 'Another player rules here.'; const old = g.seats.findIndex((q, i) => q.p === p && st.civs[i].alive); if (old >= 0) g.seats[old].p = ''; s.p = p; s.since = s.last = y; s.regent = v[1] >= 0 && v[1] <= 2 ? v[1] : 1; S.log('architect', 3, [civ], c.capital, `A player takes the throne of ${c.name}.`, [['People', S.num(c.pop)], ['Settlements', String(c.towns)]]); return null; }
  if (p !== s.p) return 'You do not rule this civilization.'; if (!c.alive) return `${c.name} has fallen.`; if (p) s.last = y;
  const o = st.civs[v[0]], other = (): string | null => (!o?.alive || o === c ? 'Choose another living civilization.' : !S.peek(civ, o.id)?.met ? `${c.name} has never met ${o.name}.` : null), r = o && o !== c ? S.peek(civ, o.id) : undefined;
  switch (op) {
    case 'leave': s.p = ''; for (const t of st.gov?.cities ?? []) if (st.towns[t.town].civ === civ) t.auto = 1; return null;
    case 'regent': s.regent = clamp(Math.floor(v[0]) || 0, 0, 2); return null;
    case 'here': return null;
    case 'advance': return advance(S, c);
    case 'tax': c.tax = clamp(Number.isFinite(v[0]) ? v[0] : c.tax, 0.02, 0.6); return null;
    case 'budget': { const i = v[0], x = clamp(Number.isFinite(v[1]) ? v[1] : 0, 0, 0.8); if (!(i >= 0 && i < 5)) return 'No such budget.'; const rest = c.budget.reduce((q, b, k) => q + (k === i ? 0 : b), 0); c.budget[i] = x; if (rest + x > 1.1) for (let k = 0; k < 5; k++) if (k !== i) c.budget[k] *= (1.1 - x) / Math.max(0.01, rest); return null; }
    case 'law': { const l = LAWS[v[0]], n = l?.need[v[1]]; if (!l?.opts[v[1]]) return 'No such law.'; if (n && !c.tech[TX[n]]) return `That needs ${TECHS[TX[n]].name.toLowerCase()}.`; if (c.laws[v[0]] === v[1]) return null; c.laws[v[0]] = v[1]; c.legit = clamp(c.legit - 0.02); S.log('reform', 2, [civ], c.capital, `${c.ruler.name} changes ${l.name.toLowerCase()} law in ${c.name} to ${l.opts[v[1]].toLowerCase()}.`, [['Legitimacy', pct(c.legit)]]); return null; }
    case 'gov': { const G = GOVS[v[0]]; if (!G) return 'No such government.'; if (G.need && !c.tech[TX[G.need]]) return `That needs ${TECHS[TX[G.need]].name.toLowerCase()}.`; if (c.gov === v[0]) return null; if (y - c.govSince < 25) return `The last change is too fresh. Wait ${25 - (y - c.govSince)} years.`; const fit = soc.suits(S, c, v[0]) - soc.suits(S, c, c.gov); c.gov = v[0]; c.govSince = y; c.legit = clamp(c.legit - 0.14 + 0.5 * fit, 0.05, 1); c.psi += fit < 0 ? 0.2 : 0; soc.crown(S, c, true, true); S.log('reform', 3, [civ], c.capital, `${c.name} becomes a ${G.name.toLowerCase()} by decree. ${c.ruler.name} takes office.`, [['Fit with those who hold power', fit > 0 ? 'better than before' : 'worse than before']]); return null; }
    case 'research': { const t = TECHS[v[0]]; if (!t || c.tech[v[0]]) return 'They know that already.'; if (S.cfg.ages && t.era > c.era) return `That belongs to the ${ERAS[t.era]} age. Enter it first.`; if (!t.pre.every(q => c.tech[q])) return `Learn ${t.pre.filter(q => !c.tech[q]).map(q => TECHS[q].name.toLowerCase()).join(' and ')} first.`; if (!t.need.every(d => soc.access(S, c, d))) return 'They cannot get the raw material for it.'; c.focus = v[0]; return null; }
    case 'offer': { const kind = a[2] as Deal, n = Number(a[3]) || 0, bad = other(); if (bad) return bad; const why = barred(S, c, o, r!, kind); if (why) return why; g.offers = g.offers.filter(q => !(q.from === civ && q.to === o.id && q.kind === kind)); g.offers.push({ id: g.next++, from: civ, to: o.id, kind, n: clamp(n, 0, 0.5), y, k: st.gov!.sub, about: -1 }); return null; }
    case 'answer': { const i = g.offers.findIndex(q => q.id === v[0] && q.to === civ); if (i < 0) return 'That offer is no longer open.'; settle(S, g.offers.splice(i, 1)[0], v[1] === 1); return null; }
    case 'answers': { const kind = String(a[1]), l = g.offers.filter(q => q.to === civ && q.kind === kind); if (!l.length) return 'No such offer is open.'; g.offers = g.offers.filter(q => !l.includes(q)); for (const q of l) settle(S, q, v[1] === 1); return null; }
    case 'war': { const bad = other(); if (bad) return bad; if (sheltered(S, c)) return 'Stone age peoples do not wage war. Enter the bronze age first.'; if (sheltered(S, o)) return `${o.name} is still in the stone age. No one makes war on them before the year ${S.cfg.play!.start + TRUCE}.`; if (r!.war) return 'You are already at war.'; const oath = r!.ally > 0 || r!.truce > y; if (oath) { c.legit = clamp(c.legit - 0.14); for (const q of S.rels(civ)) if (q.met) { const w = q.a === civ ? q.b : q.a; lean(S, w, civ, -0.35); q.view -= 12; } S.log('pact', 3, [civ, o.id], c.capital, `${c.name} breaks its word to ${o.name}. Every court takes note.`, [['What was broken', r!.ally ? 'an alliance' : 'a truce']]); } r!.truce = 0; r!.ally = 0; dip.declare(S, r!, c, o, power(S, c) / (power(S, c) + power(S, o)), true); lean(S, o.id, civ, -0.5); call(S, c, o); return null; }
    case 'break': { const bad = other(); if (bad) return bad; if (!r!.ally && !r!.trade) return 'There is no treaty to end.'; r!.ally = r!.trade = 0; r!.view -= 18; lean(S, o.id, civ, -0.2); S.log('pact', 2, [civ, o.id], c.capital, `${c.name} ends its treaties with ${o.name}.`, []); return null; }
    case 'gift': { const bad = other(); if (bad) return bad; const n = c.treasury * clamp(Number(a[2]) || 0, 0, 1); if (n < 1) return 'The treasury is empty.'; c.treasury -= n; o.treasury += n; const worth = clamp(n / Math.max(1, o.gdp * 0.04), 0, 1); r!.view = clamp(r!.view + 26 * worth, -100, 100); lean(S, o.id, civ, 0.22 * worth); S.log('pact', 1, [civ, o.id], o.capital, `${c.name} sends a gift to ${o.name}.`, [['Worth', `${pct(n / Math.max(1, o.gdp))} of a year’s output`]]); return null; }
    case 'raise': { const t = st.towns[v[0]], n = Math.floor(v[1]); if (!t?.alive || t.civ !== civ) return 'That is not your settlement.'; const top = levyMax(S, t); if (top < 100) return `${t.name} cannot give more soldiers for now.`; const m = clamp(n, 100, top), bill = menCost(c, m); if (!(m > 0)) return 'Say how many.'; if (c.treasury < bill) return `The treasury is short by ${S.num(bill - c.treasury)}.`; c.treasury -= bill; t.adults -= m; s.levy[t.id] = y; const at = g.forces.find(f => f.civ === civ && f.cell === t.cell && !f.path.length && f.goal < 0); if (at) { at.men += m; at.full = Math.max(at.full, at.men); if (/Fleet/.test(at.name)) at.name = label(S, civ, false); equip(S, at); } else equip(S, muster(S, civ, t.cell, m, 0, t.id, 2)); return null; }
    case 'ships': { const t = st.towns[v[0]], n = clamp(Math.floor(v[1]) || 0, 1, 12); if (!t?.alive || t.civ !== civ) return 'That is not your settlement.'; if (!t.coastal) return `${t.name} has no harbour on the sea.`; if (c.mul.sail < 1) return 'They have not learned to build boats.'; const bill = shipCost(c, n); if (c.treasury < bill) return `The treasury is short by ${S.num(bill - c.treasury)}.`; c.treasury -= bill; const at = g.forces.find(f => f.civ === civ && f.cell === t.cell && !f.path.length); if (at && at.ready === 0) { at.ships += n; at.ready = 9; } else muster(S, civ, t.cell, 0, n, t.id, 9); return null; }
    case 'march': { const f = g.forces.find(q => q.id === v[0] && q.civ === civ); if (!f) return 'That force is gone.'; return march(S, f, v[1]); }
    case 'halt': { const f = g.forces.find(q => q.id === v[0] && q.civ === civ); if (!f) return 'That force is gone.'; f.path = []; f.goal = -1; f.siege = 0; return null; }
    case 'split': { const f = g.forces.find(q => q.id === v[0] && q.civ === civ); if (!f) return 'That force is gone.'; const m = Math.floor(clamp(v[1] || 0, 0, f.men)), n = Math.floor(clamp(v[2] || 0, 0, f.ships)); if (m + n * 100 < 100 || (m === f.men && n === f.ships)) return 'Leave something on both sides.'; if (n > 0 && m === 0 && S.planet.land[f.cell] && !S.planet.coast[f.cell]) return 'Ships cannot stay inland.'; const k = f.kit ? (f.kit * m) / Math.max(1, f.men) : 0; f.men -= m; f.ships -= n; const q = muster(S, civ, f.cell, m, n, f.home); if (k) { q.kit = k; f.kit! -= k; } if (f.u) { const part = m / Math.max(1, m + f.men); q.u = none(); for (let i = 0; i < KINDS; i++) move(f.u, q.u, i, f.u[i] * (i === U.warships ? n / Math.max(0.1, n + f.ships) : part)); } q.ready = 1; return null; }
    case 'disband': { const i = g.forces.findIndex(q => q.id === v[0] && q.civ === civ), f = g.forces[i]; if (!f) return 'That force is gone.'; const t = near(S, f.cell, q => q.civ === civ); if (t) t.adults += f.men; if (f.kit) s.arms = (s.arms ?? 0) + Math.min(f.kit, f.men); if (f.u) { s.park ??= none(); for (let k = 0; k < KINDS; k++) move(f.u, s.park, k, f.u[k]); } c.treasury += shipCost(c, f.ships) * 0.3; g.forces.splice(i, 1); return null; }
    case 'ban': { const bad = other(); if (bad) return bad; if (!S.cfg.supply) return 'That order is not understood.'; const on = v[1] === 1, l = (s.ban ??= []), at = l.indexOf(o.id); if (on === at >= 0) return null; if (on) { l.push(o.id); r!.view = clamp(r!.view - 14, -100, 100); lean(S, o.id, civ, -0.1); S.log('economy', 2, [civ, o.id], o.capital, `${c.name} stops all trade in raw materials with ${o.name}.`, []); } else { l.splice(at, 1); S.log('economy', 1, [civ, o.id], o.capital, `${c.name} trades raw materials with ${o.name} again.`, []); } return null; }
    case 'attach': { const f = g.forces.find(q => q.id === v[0] && q.civ === civ), k = v[1], n = v[2]; if (!f) return 'That force is gone.'; if (!S.cfg.units || !UNITS[k] || !Number.isFinite(n) || !n) return 'There is no such unit.'; if (!atHome(S, f)) return 'Only a force resting in a friendly town can change what goes with it.'; if (n > 0 && k === U.missiles) return 'Missiles are launched from your towns. They do not march.'; if (n > 0 && k === U.warships && !(f.ships > 0)) return 'Warships sail with a fleet. Choose one that has ships.'; if (n > 0 && k !== U.warships && f.men < 40) return 'They need soldiers to go with.'; const fits = n > 0 && UNITS[k].worth ? spare(f) / UNITS[k].worth : Infinity; if (fits < 1) return 'This army has as much as its soldiers can guard and supply. Raise more soldiers.'; s.park ??= none(); f.u ??= none(); return (n > 0 ? move(s.park, f.u, k, Math.min(n, fits)) : move(f.u, s.park, k, -n)) > 0 ? null : 'There are none to move.'; }
    case 'deploy': return !S.cfg.units ? 'There is no such unit.' : deploy(S, civ) > 0 ? null : 'Nothing to share out, or no army is resting in one of your towns.';
    case 'strike': { const f = g.forces.find(q => q.id === v[0] && q.civ === civ); if (!f) return 'That force is gone.'; return strike(S, c, f, f.u?.[U.planes] ?? 0, v[1]); }
    case 'launch': { const n = Math.floor(v[0]); if (!(n >= 1) || (s.park?.[U.missiles] ?? 0) < 1) return 'You have no missiles ready.'; return strike(S, c, null, Math.min(n, s.park![U.missiles]), v[1]); }
    case 'colony': { const q = plan(S, c, v[0]); if (typeof q === 'string') return q; c.treasury -= q.bill; S.plant(c, q.from, v[0]); return null; }
  }
  return 'That order is not understood.';
}
/** Why a kind of treaty cannot even be discussed, or null. */
export function barred(S: Sim, c: Civ, o: Civ, r: Rel, kind: Deal): string | null {
  if (kind === 'peace') return r.war ? null : 'You are not at war.'; if (r.war) return 'You are at war. Make peace first.';
  if (kind === 'trade') return r.trade ? 'You already have a trade pact.' : !c.tech[TX.writing] || !o.tech[TX.writing] ? 'Both sides need writing to sign a treaty.' : null;
  if (kind === 'ally') return r.ally ? 'You are already allies.' : null; if (kind === 'tribute') return r.ally ? 'Allies do not demand tribute.' : null; return 'That cannot be offered.';
}
/** The victim's allies are called to arms: AIs answer in their own time, people get an offer. */
function call(S: Sim, x: Civ, d: Civ) { const g = game(S); for (const q of S.rels(d.id)) { if (!q.ally) continue; const w = q.a === d.id ? q.b : q.a; if (w === x.id || S.peek(w, x.id)?.war) continue; g.offers.push({ id: g.next++, from: d.id, to: w, kind: 'call', n: 0, y: S.st.year, k: S.st.gov!.sub, about: x.id }); } }

/** An offer is accepted or turned down. */
export function settle(S: Sim, q: Offer, yes: boolean, why = '') {
  const st = S.st, a = st.civs[q.from], b = st.civs[q.to], r = S.rel(q.from, q.to), y = st.year; if (!a.alive || !b.alive) return; const because: [string, string][] = why ? [['Reason', why]] : [];
  if (q.kind === 'call') { const x = st.civs[q.about], z = S.rel(b.id, x.id); if (!x.alive || !r.ally) return; if (yes) { z.met ||= y; z.war = y; z.wars++; z.score = 0; z.trade = z.ally = 0; z.view = Math.min(z.view, -45); z.cause = `its alliance with ${a.name}`; lean(S, a.id, b.id, 0.3); S.log('war', 3, [b.id, x.id, a.id], b.capital, `${b.name} honours its alliance with ${a.name} and goes to war with ${x.name}.`, because); } else { r.ally = 0; r.view -= 25; lean(S, a.id, b.id, -0.5); S.log('pact', 3, [b.id, a.id], b.capital, `${b.name} will not fight for ${a.name}. The alliance is over.`, because); } return; }
  if (!yes) { r.view -= q.kind === 'tribute' ? 14 : 2; S.log('pact', q.kind === 'tribute' ? 2 : 1, [q.from, q.to], b.capital, `${b.name} turns down ${{ trade: 'a trade pact with', ally: 'an alliance with', peace: 'peace with', tribute: 'the demands of', call: '' }[q.kind]} ${a.name}.`, because); return; }
  if (barred(S, a, b, r, q.kind)) return;
  if (q.kind === 'trade') { r.trade = y; r.view += 6; S.log('pact', 2, [a.id, b.id], a.capital, `${a.name} and ${b.name} sign a trade pact.`, because); }
  else if (q.kind === 'ally') { r.ally = y; r.view = Math.max(r.view + 12, 20); lean(S, a.id, b.id, 0.25); lean(S, b.id, a.id, 0.25); S.log('pact', 3, [a.id, b.id], a.capital, `${a.name} and ${b.name} swear an alliance.`, because); }
  else if (q.kind === 'peace') { if (q.n > 0) { const x = Math.min(a.treasury, a.gdp * q.n); a.treasury -= x; b.treasury += x; } r.quiet = 0; dip.peace(S, r); for (const f of [...forcesOf(S, a.id), ...forcesOf(S, b.id)]) if (f.goal >= 0 && [a.id, b.id].includes(st.towns[f.goal].civ) && st.towns[f.goal].civ !== f.civ) { f.path = []; f.goal = -1; f.siege = 0; goHome(S, f); } }
  else if (q.kind === 'tribute') { const x = Math.min(b.treasury * 0.8, b.gdp * Math.max(0.02, q.n)); b.treasury -= x; a.treasury += x; b.legit = clamp(b.legit - 0.05); r.view -= 8; r.truce = Math.max(r.truce, y + 12); S.log('pact', 2, [a.id, b.id], b.capital, `${b.name} pays tribute to ${a.name}.`, [...because, ['Paid', S.num(x)]]); }
}

// ------------------------------------------------------------------- forces
export function near(S: Sim, cell: number, ok: (t: Settlement) => boolean): Settlement | null { let b: Settlement | null = null, bd = 9; for (const t of S.live()) { if (!ok(t)) continue; const d = S.dist(t.cell, cell); if (d < bd) { bd = d; b = t; } } return b; }
const townAt = (S: Sim, cell: number) => { const o = S.st.owner[cell]; return o >= 0 && S.st.towns[o].cell === cell ? S.st.towns[o] : null; };
export const friendly = (S: Sim, a: number, b: number) => a === b || !!S.peek(a, b)?.ally, foes = (S: Sim, a: number, b: number) => a !== b && !!S.peek(a, b)?.war;
/** Send a force somewhere: a cell, or the settlement standing on it. */
export function march(S: Sim, f: Force, to: number): string | null {
  const st = S.st, c = st.civs[f.civ], p = S.planet; if (!(to >= 0 && to < p.n)) return 'Choose a place on the map.'; const t = townAt(S, to); if (t && !friendly(S, f.civ, t.civ) && !foes(S, f.civ, t.civ)) return `You are not at war with ${st.civs[t.civ].name}.`;
  if (to === f.cell) { f.path = []; f.goal = t && t.civ !== f.civ ? t.id : -1; return null; } if (f.men < 1 && p.land[to] && !(t && t.coastal && friendly(S, f.civ, t.civ))) return 'Ships can only sail to open water or a friendly harbour.';
  const load = S.cfg.units ? room(f) : f.men, carry = f.ships * shipCap(c) >= load, w = S.way(f.cell, to, f.men < 1 ? 1 : f.ships > 0 && carry ? 2 : 0, c); if (!w) return f.men > 0 && !carry ? (f.ships ? `These ships carry only ${S.num(f.ships * shipCap(c))} soldiers${load > f.men ? `, and this army needs room for ${S.num(load)}` : ''}.` : 'There is no way over land. The army needs ships.') : 'There is no way there.';
  f.path = w.path.slice(1); f.prog = 0; f.goal = t && t.civ !== f.civ && foes(S, f.civ, t.civ) ? t.id : -1; f.siege = 0; return null;
}
export function goHome(S: Sim, f: Force) { const t = near(S, f.cell, q => q.civ === f.civ && (f.men > 0 || q.coastal)); if (t) march(S, f, t.cell); }
const speed = (S: Sim, c: Civ, sea: boolean) => (sea ? 15 + 5 * c.mul.sail : 9 * (c.tech[TX.engineering] ? 1.25 : 1) * (c.tech[TX.railway] ? 1.9 : 1) * (c.tech[TX.engine] ? 1.4 : 1)) / TICKS;

/** Ticks until a marching force arrives. */
export function eta(S: Sim, f: Force): number { const c = S.st.civs[f.civ]; let n = f.ready, p = f.prog; for (const i of f.path) { const sea = !S.planet.land[i], v = speed(S, c, sea) / Math.max(0.3, S.toll(i, sea ? Math.max(1, c.mul.sail) : 0)); n += Math.max(1, Math.ceil((1 - p) / v)); p = 0; } return n; }
export interface Threat { civ: number; force: number; town: number; cell: number; at: number; men: number; /** soldiers inside: the town's guards and any friendly army */ guards: number; /** how many times stronger they are than the guards */ odds: number; ticks: number }
/** Enemy armies on their way to this realm's towns. */
export function threats(S: Sim, civ: number): Threat[] {
  const out: Threat[] = [], g = game(S); for (const f of g.forces) { if (f.goal < 0 || !f.path.length || f.men < 40 || !foes(S, f.civ, civ)) continue; const t = S.st.towns[f.goal]; if (!t.alive || t.civ !== civ) continue; const c = S.st.civs[f.civ], d = S.st.civs[civ], A = (f.men * edge(f) + (f.u ? siegeWorth(f.u, S.cfg.supply ? run(S, f.civ) : 1) : 0)) * quality(S, c), D = (garrison(t) + 30) * quality(S, d) * wall(S, t), help = g.forces.filter(q => q.cell === t.cell && friendly(S, q.civ, civ)).reduce((a, q) => a + q.men, 0); out.push({ civ: f.civ, force: f.id, town: t.id, cell: t.cell, at: f.cell, men: Math.round(f.men), guards: Math.round(garrison(t) + 30 + help), odds: A / Math.max(1, D + help * quality(S, d)), ticks: eta(S, f) }); } return out;
}
/** What the war chest gains or loses in a year as things stand. Everything the budget leaves over goes into it, and overspending comes out of it. */
export function balance(S: Sim, c: Civ): number { let share = 0; for (const b of c.budget) share += b; let bill = 0; for (const f of forcesOf(S, c.id)) bill += keep(c, f); return c.revenue * (1 - share + 0.6 * c.budget[0]) - c.debt * 0.035 - bill; }

/** One tick: answer letters, move, meet, besiege. */
export function tick(S: Sim) {
  const g = game(S), st = S.st, k = st.gov!.sub, key = 64 * k; if (g.offers.length) answers(S);
  for (const f of g.forces) {
    if (f.ready > 0) { f.ready--; continue; } if (!f.path.length) continue; const c = st.civs[f.civ], next = f.path[0], sea = !S.planet.land[next]; f.prog += speed(S, c, sea) / Math.max(0.3, S.toll(next, sea ? Math.max(1, c.mul.sail) : 0)); if (f.prog < 1) continue; f.prog = 0; f.path.shift();
    // ships stay on the water: put ashore, or left in port when the men go inland
    if (!sea && f.ships > 0) { const t = townAt(S, next), dock = t && t.coastal && friendly(S, f.civ, t.civ) && !f.path.length; if (!dock) { if (!S.planet.land[f.cell] || townAt(S, f.cell)?.coastal) { const q = muster(S, f.civ, f.cell, 0, f.ships, f.home); q.name = label(S, f.civ, true); if (f.u?.[U.warships]) { q.u = none(); move(f.u, q.u, U.warships, f.u[U.warships]); } } f.ships = 0; } } f.cell = next;
  }
  if (k % 3 === 0) { meet(S, key); besiege(S, key); } if (S.cfg.units && k % 6 === 3) airwar(S, key);
  g.forces = g.forces.filter(f => st.civs[f.civ].alive && (f.men >= 40 || f.ships > 0)); for (const f of g.forces) { f.ships = Math.max(0, f.ships); if (f.men < 40) f.men = 0; }
  // two forces of one ruler resting in one place become one
  for (let i = 0; i < g.forces.length; i++) for (let j = i + 1; j < g.forces.length; j++) { const a = g.forces[i], b = g.forces[j]; if (a.civ !== b.civ || a.cell !== b.cell || a.path.length || b.path.length || a.ready || b.ready || (a.goal >= 0) !== (b.goal >= 0) || (a.men < 1) !== (b.men < 1)) continue; a.men += b.men; if (b.kit) a.kit = (a.kit ?? 0) + b.kit; join(a, b); a.ships += b.ships; a.full = Math.max(a.full, a.men); g.forces.splice(j--, 1); }
}
/** Machines without fuel fight from where they stand. */
const run = (S: Sim, civ: number) => 0.3 + 0.7 * (game(S).seats[civ]?.fuel ?? 1);
const strength = (S: Sim, f: Force, sea: boolean, e: Force) => (sea ? f.ships * 700 * convoy(S.st.civs[f.civ]) + f.men * 0.15 + (f.u ? seaWorth(f.u) * run(S, f.civ) : 0) : against(f, f.men * edge(f), e, S.cfg.supply ? run(S, f.civ) : 1)) * quality(S, S.st.civs[f.civ]) * (0.6 + 0.4 * f.grit);
/** One round of a battle: who fought whom, how many stood before and after, and which force broke, if one did. */
export interface Tale { t: number; a: number; b: number; fa: number; fb: number; na: string; nb: string; a0: number; a1: number; b0: number; b1: number; broke: number; cell: number }
function meet(S: Sim, key: number) {
  const g = game(S), st = S.st, ring = S.cell * 1.25;
  for (let i = 0; i < g.forces.length; i++) for (let j = i + 1; j < g.forces.length; j++) {
    const a = g.forces[i], b = g.forces[j]; if (a.men + a.ships < 1 || b.men + b.ships < 1 || !foes(S, a.civ, b.civ) || S.dist(a.cell, b.cell) > ring) continue; const wa = !S.planet.land[a.cell], wb = !S.planet.land[b.cell], sea = wa || wb; if (sea ? !(a.ships > 0) || !(b.ships > 0) : a.men < 40 || b.men < 40) continue; // fleets fight fleets, armies fight armies
    const pa = strength(S, a, sea, b), pb = strength(S, b, sea, a), luck = 0.8 + 0.4 * S.u(300, key + i, j), ra = pa / (pa + pb), hurt = (f: Force, x: number) => { const l = clamp(x, 0, 0.5); f.men *= 1 - (sea ? l * 0.8 : l); thin(f.u, l * 0.8); if (sea) f.ships = Math.max(0, f.ships - f.ships * l - (S.u(301, key, f.id) < l ? 0.5 : 0)); f.grit = clamp(f.grit - l * 1.4); if (f.ships < 0.5) { if (sea) f.men = 0; f.ships = 0; } f.ships = Math.round(f.ships * 10) / 10; };
    const start = Math.round(a.men + b.men), told = personOf(S, a.civ) || personOf(S, b.civ) ? { t: st.year * TICKS + key / 64, a: a.civ, b: b.civ, fa: a.id, fb: b.id, na: a.name, nb: b.name, a0: Math.round(a.men), a1: 0, b0: Math.round(b.men), b1: 0, broke: -1, cell: a.cell } : null; hurt(a, 0.17 * (1 - ra) * 2 * luck * (1 - ra)); hurt(b, 0.17 * ra * 2 * ((S.cfg.units ? 2 : 1.6) - luck) * ra); /* older worlds favoured the younger of two armies; they keep it so that they replay */ const lose = a.grit < 0.42 || a.men + a.ships * 300 < 60 ? a : b.grit < 0.42 || b.men + b.ships * 300 < 60 ? b : null; if (told) { told.a1 = Math.round(a.men * (lose === a ? 0.75 : 1)); told.b1 = Math.round(b.men * (lose === b ? 0.75 : 1)); told.broke = lose ? lose.id : -1; S.tales.push(told); if (S.tales.length > 400) S.tales.shift(); } if (!lose) continue;
    const win = lose === a ? b : a, W = st.civs[win.civ], X = st.civs[lose.civ], t = near(S, lose.cell, () => true); W.legit = clamp(W.legit + 0.02); X.legit = clamp(X.legit - 0.03); X.weary = clamp(X.weary + 0.05); if (lose.kit) { const left = lose.kit * 0.3, w = g.seats[win.civ]; lose.kit -= left; if (w) w.arms = (w.arms ?? 0) + left * 0.7; } /* the beaten drop their weapons */ lose.men *= 0.75; thin(lose.u, 0.25); lose.grit = 0.5; win.grit = Math.max(win.grit, 0.6); lose.path = []; lose.goal = -1; if (lose.men + lose.ships > 0) goHome(S, lose);
    const r = S.rel(W.id, X.id); r.quiet = 0; if (start > 1500 || sea) S.log('war', start > 20000 ? 3 : 2, [W.id, X.id], t?.id ?? -1, sea ? `The ${win.name} of ${W.name} drives ${X.name} from the sea${t ? ` off ${t.name}` : ''}.` : `${W.name} defeats ${X.name} in the field${t ? ` near ${t.name}` : ''}.`, [['On the field', S.num(start)], ['Balance of force', `${pct(lose === a ? 1 - ra : ra)} to ${pct(lose === a ? ra : 1 - ra)}`]]);
  }
}
function besiege(S: Sim, key: number) {
  const g = game(S), st = S.st;
  for (const f of [...g.forces]) {
    if (f.goal < 0 || f.path.length || f.men < 40) continue; const t = st.towns[f.goal], c = st.civs[f.civ]; if (!t.alive || f.cell !== t.cell || !foes(S, f.civ, t.civ)) { f.goal = -1; f.siege = 0; continue; } const d = st.civs[t.civ];
    if (g.forces.some(q => q.civ !== f.civ && foes(S, q.civ, f.civ) && q.men > 40 && S.dist(q.cell, f.cell) < S.cell * 1.25)) continue; // fight the relief first
    const A = (f.men * edge(f) + (f.u ? siegeWorth(f.u, S.cfg.supply ? run(S, f.civ) : 1) : 0)) * quality(S, c) * (0.6 + 0.4 * f.grit), D = (garrison(t) + 30) * quality(S, d) * wall(S, t), o = A / (A + D), luck = 0.7 + 0.6 * S.u(302, key, f.id); f.men *= 1 - 0.055 * (1 - o) * luck; t.adults *= 1 - 0.0022 * o; t.stock[0] *= 0.93; t.infra *= 0.985; f.siege += clamp((o - 0.34) * 0.62, -0.06, 0.34) * luck; f.siege = clamp(f.siege); f.grit = clamp(f.grit + (o > 0.5 ? 0.02 : -0.05)); S.rel(f.civ, t.civ).quiet = 0;
    if (f.grit < 0.35) { S.log('war', 2, [d.id, c.id], t.id, `${t.name} holds out. ${c.name} gives up the siege.`, [['Walls', pct(t.walls)], ['Balance of force', `${pct(1 - o)} to ${pct(o)}`]]); f.goal = -1; f.siege = 0; goHome(S, f); continue; }
    if (f.siege < 1) continue; const r = S.rel(c.id, d.id), own = r.a === c.id; dip.capture(S, t, t, c, d, r); r.score += own ? 1 : -1; f.goal = -1; f.siege = 0; f.grit = clamp(f.grit + 0.25); for (const q of g.forces) if (q.goal === t.id) { q.goal = -1; q.siege = 0; } if (!d.alive) fallen(S, d);
  }
}
// ------------------------------------------------------------------- from the air
/** How far planes and missiles reach, across a globe of radius one. A twentieth is some 320 km on Earth. */
export const REACH = { air: 0.21, missile: 0.5 };
/** Bombers from a force, or missiles from a town, at whatever stands on a cell. */
export function strike(S: Sim, c: Civ, f: Force | null, n: number, cell: number): string | null {
  const st = S.st, g = game(S), now = st.year * TICKS + st.gov!.sub, rocket = !f, s = g.seats[c.id]; if (!S.cfg.units) return 'There is no such unit.'; if (!(cell >= 0 && cell < S.planet.n)) return 'Choose a target on the map.'; if (n < 1) return 'There are no planes in this force.'; if (f && now - (f.flew ?? -99) < 6) return 'The planes are being made ready. Wait two months.';
  if (f && (s.fuel ?? 1) < 0.25) return 'There is no oil to fly them.'; if (f) n *= Math.min(1, 0.4 + 0.6 * (s.fuel ?? 1));
  const host = g.forces.filter(q => foes(S, q.civ, c.id) && q.men + q.ships > 0 && S.dist(q.cell, cell) < S.cell * 1.1).sort((a, b) => S.dist(a.cell, cell) - S.dist(b.cell, cell) || b.men - a.men || a.id - b.id)[0], owner = st.owner[cell], town = owner >= 0 && foes(S, st.towns[owner].civ, c.id) ? st.towns[owner] : null; if (!host && !town) return 'There is no enemy there.';
  const at = host ? host.cell : town!.cell, base = f ? null : near(S, at, q => q.civ === c.id), from = f ? f.cell : base?.cell ?? -1; if (from < 0 || S.dist(from, at) > (rocket ? REACH.missile : REACH.air)) return rocket ? 'No town of yours is near enough to reach that.' : 'That is beyond the reach of these planes. Move the force closer.';
  const them = st.civs[host ? host.civ : town!.civ], shield = ((host?.u?.[U.flak] ?? 0) + (st.owner[at] >= 0 && st.towns[st.owner[at]].civ === them.id ? 0.2 * (g.seats[them.id].park?.[U.flak] ?? 0) : 0)) * UNITS[U.flak].worth * 2.4 * quality(S, them), force = n * (rocket ? 700 : UNITS[U.planes].worth) * quality(S, c), stopped = clamp(shield / Math.max(1, shield + force)) * (rocket ? 0.85 : 0.6), hit = force * (1 - stopped) * (rocket ? 0.3 : 0.17); let l: number;
  if (f) { f.flew = now; f.u![U.planes] *= 1 - 0.3 * stopped; if (f.u![U.planes] < 0.5) f.u![U.planes] = 0; } else s.park![U.missiles] -= n;
  if (host) { const w = ((host.men + worth(host.u)) * 2.2 + host.ships * 700 * convoy(them)) * quality(S, them); l = clamp(hit / Math.max(1, hit + w), 0, 0.3); host.men *= 1 - l; thin(host.u, l); host.ships = Math.round(host.ships * (1 - l * 0.8) * 10) / 10; host.grit = clamp(host.grit - l * 0.9); }
  else { const w = (garrison(town!) + 30) * quality(S, them) * 3; l = clamp(hit / Math.max(1, hit + w), 0, 0.6); town!.adults *= 1 - 0.008 * l; town!.walls *= 1 - 0.4 * l; town!.infra *= 1 - 0.12 * l; town!.stock[0] *= 1 - 0.2 * l; town!.unrest = clamp(town!.unrest + 0.05 * l); const own = S.cityOf(town!.id); if (own) { smite(S, own, 'raid', l); own.hit = rocket ? -now : now; } }
  const r = S.rel(c.id, them.id), t = town ?? near(S, at, () => true); r.quiet = 0; them.weary = clamp(them.weary + 0.03 * l); S.log('war', l > 0.15 ? 2 : 1, [c.id, them.id], t?.id ?? -1, rocket ? `${c.name} fires ${S.num(Math.round(n))} missiles at ${host ? `the ${host.name} of ${them.name}` : town!.name}.` : `Planes of ${c.name} strike ${host ? `the ${host.name} of ${them.name}` : town!.name}.`, [['Shot down', pct(stopped)], [host ? 'Losses' : 'Damage', pct(l)]], undefined, { fx: rocket ? 'missile' : 'air', from, to: at }); return null;
}
/** AI rulers send their planes and missiles at the nearest threat. */
function airwar(S: Sim, key: number) {
  const g = game(S), st = S.st; for (const f of [...g.forces]) if ((f.u?.[U.planes] ?? 0) >= 3 && !handsOn(S, f.civ) && S.u(303, key, f.id) < 0.55) { const t = target(S, f.civ, f.cell, REACH.air); if (t >= 0) strike(S, st.civs[f.civ], f, f.u![U.planes], t); }
  for (const c of st.civs) { const n = g.seats[c.id]?.park?.[U.missiles] ?? 0; if (!c.alive || n < 4 || handsOn(S, c.id) || !S.atWar(c.id) || S.u(304, key, c.id) > 0.12) continue; const t = target(S, c.id, st.towns[c.capital].cell, REACH.missile); if (t >= 0) strike(S, c, null, Math.ceil(n * 0.4), t); }
}
function target(S: Sim, civ: number, cell: number, reach: number): number { let b = -1, bd = reach; for (const f of game(S).forces) if (f.men + f.ships > 0 && foes(S, f.civ, civ)) { const d = S.dist(f.cell, cell); if (d < bd) { bd = d; b = f.cell; } } if (b >= 0) return b; for (const r of S.rels(civ)) if (r.war) for (const t of S.townsOf(r.a === civ ? r.b : r.a)) { const d = S.dist(t.cell, cell); if (d < bd) { bd = d; b = t.cell; } } return b; }
function fallen(S: Sim, c: Civ) { const g = game(S); g.forces = g.forces.filter(f => f.civ !== c.id); g.offers = g.offers.filter(q => q.from !== c.id && q.to !== c.id); if (g.seats[c.id]) g.seats[c.id].fell = S.st.year; }

// ------------------------------------------------------------------- the year
export const PARTS = ['People', 'Land', 'Wealth', 'Knowledge', 'Renown'] as const;
export function yearly(S: Sim) {
  const g = game(S), st = S.st, y = st.year; while (g.seats.length < st.civs.length) g.seats.push(seat()); for (const c of st.civs) if (!c.alive && g.forces.some(f => f.civ === c.id)) fallen(S, c);
  if (S.cfg.ages && y === S.cfg.play!.start) for (const c of st.civs) if (c.alive) c.treasury = Math.max(c.treasury, c.gdp * DOWRY);
  if (S.cfg.supply) supply(S);
  for (const c of st.civs) {
    if (!c.alive) continue; let bill = 0; for (const f of forcesOf(S, c.id)) { bill += keep(c, f); const t = townAt(S, f.cell); if (t && friendly(S, f.civ, t.civ)) f.grit = clamp(f.grit + 0.35); else f.grit = clamp(f.grit + 0.06); if (!S.planet.land[f.cell] || !t) f.men *= 0.985; }
    c.treasury -= bill; if (c.treasury < 0) { const short = clamp(-c.treasury / Math.max(1, bill)); c.treasury = 0; for (const f of forcesOf(S, c.id)) { f.men *= 1 - 0.3 * short; thin(f.u, 0.3 * short); f.grit = clamp(f.grit - 0.3 * short); } }
    if (S.cfg.arms) { // every town keeps a few smiths; real workshops in governed towns come on top
      const s = g.seats[c.id]; s.arms = Math.min(c.pop * 0.08, (s.arms ?? 0) * 0.985 + (c.tech[TX.copper] ? c.pop * 0.0013 : 0)); for (const f of forcesOf(S, c.id)) { if (f.kit) f.kit = Math.min(f.kit, f.men); if (!f.path.length) { const t = townAt(S, f.cell); if (t && friendly(S, f.civ, t.civ)) equip(S, f); } } }
    if (S.cfg.units) { wear(c, g.seats[c.id].park); for (const f of forcesOf(S, c.id)) if (f.u) { wear(c, f.u); const w = worth(f.u), most = f.men * SUPPORT * 1.15; if (w > most) thin(f.u, 1 - most / w); } stock(S, c, c.pop * 0.0011); if (!handsOn(S, c.id)) deploy(S, c.id, 0.35); }
    let at = 0; for (const r of S.rels(c.id)) if (r.war) at++; if (at) c.weary = clamp(c.weary + 0.018 + 0.012 * at);
  }
  for (const k in st.rels) { const r = st.rels[k]; if (!r.war) continue; r.quiet = (r.quiet ?? 0) + 1; if (r.quiet > 14) { r.quiet = 0; dip.peace(S, r); } }
  // ports with a hostile fleet outside do not trade by sea
  g.closed = []; for (const t of S.live()) if (t.coastal && g.forces.some(f => f.ships >= 1 && !S.planet.land[f.cell] && foes(S, f.civ, t.civ) && S.dist(f.cell, t.cell) < S.cell * 2.6 && !g.forces.some(q => q.civ === t.civ && q.ships >= f.ships && S.dist(q.cell, t.cell) < S.cell * 2.6))) g.closed.push(t.id);
  for (const c of st.civs) if (c.alive && !handsOn(S, c.id)) reign(S, c);
  g.offers = g.offers.filter(q => y - q.y < 6 && st.civs[q.from].alive && st.civs[q.to].alive);
  // standing
  const live = st.civs.filter(c => c.alive), sum = (f: (c: Civ) => number) => Math.max(1e-9, live.reduce((a, c) => a + f(c), 0)), P = sum(c => c.pop), A = sum(c => c.cells), Y = sum(c => c.gdp), T = Math.max(1, ...live.map(c => c.tech.reduce((a, b) => a + b, 0))), fame = (c: Civ) => S.townsOf(c.id).reduce((a, t) => a + t.wonders, 0) + 0.5 * (y - c.golden < 60 && c.golden > 0 ? 1 : 0), F = sum(fame);
  g.score = live.map(c => [c.id, 300 * c.pop / P, 200 * c.cells / A, 250 * c.gdp / Y, 150 * c.tech.reduce((a, b) => a + b, 0) / T, F > 0.4 ? 100 * fame(c) / F : 0].map((v, i) => (i ? Math.round(v * 10) / 10 : v))).sort((a, b) => b[1] + b[2] + b[3] + b[4] + b[5] - (a[1] + a[2] + a[3] + a[4] + a[5]) || a[0] - b[0]);
  for (const c of live) { const crown = (k: string, txt: string, why: [string, string][]) => { if (g.crowns.includes(k)) return; g.crowns.push(k); c.golden = y; S.log('culture', 5, [c.id], c.capital, txt, why); }; if (c.pop > P * 0.5 && live.length > 2) crown(`half:${c.id}`, `Half of humanity now lives under ${c.name}. The world has a hegemon.`, [['Share of the world', pct(c.pop / P)]]); if (c.tech[TX.orbit] && !g.crowns.some(q => q.startsWith('orbit'))) crown(`orbit:${c.id}`, `${c.name} is first among the stars.`, [['Technologies', String(c.tech.reduce((a, b) => a + b, 0))]]); }
  if (live.length === 1 && !g.crowns.includes('one')) { g.crowns.push('one'); S.log('fall', 5, [live[0].id], live[0].capital, `One banner flies over the whole world. ${live[0].name} rules alone.`, [['Settlements', String(live[0].towns)]]); }
}
void pow;
