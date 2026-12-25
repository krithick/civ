/// <reference lib="webworker" />
/** Runs one timeline off the main thread. The page asks for a year; this answers with a view of it. */
import { balance, eta, threats } from '../engine/game.ts';
import type { Tale, Threat } from '../engine/game.ts';
import { outlook } from '../engine/society.ts';
import { goals, ready } from '../engine/ages.ts';
import type { Goal } from '../engine/ages.ts';
import { haven } from '../engine/game.ts';
import type { Deal4 } from '../engine/supply.ts';
import { Timeline, decode, replicate } from '../engine/timeline.ts';
import type { Outcome, Seed } from '../engine/timeline.ts';
import type { Sim } from '../engine/sim.ts';
import { buildPlanet } from '../engine/planet.ts';
import type { Planet, PlanetConfig } from '../engine/planet.ts';
import type { Civ, Command, Faith, HistoryEvent, Settlement, WorldConfig } from '../engine/state.ts';
import { moods, stress, suits } from '../engine/society.ts';
import { landOf, popOf } from '../engine/economy.ts';
import { might } from '../engine/diplomacy.ts';
import { GOVS } from '../engine/data.ts';
import { grantSize, market, priceOf, regionDeposits, stores } from '../engine/city.ts';
import type { City, Lane } from '../engine/city.ts';
import { barred, keep, levyMax, menCost, power, shipCap, shipCost } from '../engine/game.ts';
import type { Deal, Force, Offer, Seat } from '../engine/game.ts';
import { dread, judge, style } from '../engine/rulers.ts';

export interface Pick { civ: number; town: number }
export interface RelView { a: number; b: number; view: number; war: number; ally: number; trade: number; flow: number; cause: string; wars: number }
export interface CivDetail { id: number; moods: [string, number][]; stress: { mass: number; elite: number; state: number }; suits: number[]; might: number; land: { wood: number; soil: number; dep: number[] }; goods: { made: number[]; used: number[]; price: number[]; net: number[] }; jobs: number[]; faiths: [number, number][]; langs: [string, number][]; ages: number[] }
export interface TownDetail { id: number; moods: [string, number][]; land: { fert: number; wood: number; dep: number[] }; lang: string }
/** The state of play, with this player's own means and what others would answer. */
export interface GameView {
  seats: Seat[]; forces: Force[]; offers: Offer[]; score: number[][]; closed: number[]; deals?: Deal4[]; styles: number[]; might: number[]; marks: [number, string][]; /** rounds of battle since the last look */ tales: Tale[]; replies: { p: string; n: number; why: string }[];
  me: { civ: number; levy: Record<number, number>; per1000: number; ship: number; cap: number; bill: number; fear: number; /** what the next age takes, where ages are earned */ goals: Goal[] | null; /** the rules would let it begin now. Towns are counted when a year turns */ ready: boolean; /** good land for the next town, and the price of settling it */ haven: { cell: number; bill: number } | null; /** what the war chest gains in a year */ net: number; /** years to each discovery, -1 if it cannot be studied now */ years: number[]; /** enemy armies on their way */ threats: Threat[]; /** ticks until each marching force of mine arrives */ eta: Record<number, number> } | null;
  /** what the chosen civilization would say to each proposal: possible, likely, reason */
  mind: Record<Deal, { ok: boolean; why: string; open: boolean }> | null;
}
export interface View {
  game: GameView | null;
  year: number; head: number; sub: number; cities: number[]; owner: Int16Array; wood: Float32Array; soil: Float32Array; dirt: Float32Array; dep: Uint8Array;
  towns: Settlement[]; civs: Civ[]; faiths: Faith[]; routes: { a: number; b: number; sea: boolean; path: number[]; flow: number }[]; rels: RelView[];
  world: Sim['st']['world']; co2: number; warm: number; sea: number; ghg: number; civ: CivDetail | null; town: TownDetail | null;
  events: HistoryEvent[]; evFrom: number; series: { from: number; years: number[]; world: number[][]; civ: Record<number, { from: number; rows: number[][] }> }; mark?: string;
}
/** One moment of a governed town, with what the build tools need to judge a site. */
export interface CityView { year: number; head: number; sub: number; city: City; town: Settlement; civ: Civ; deps: number[]; routes: number; tariff: number; prices: { buy: number; sell: number }[]; cap: number; grant: number; lanes: Lane[]; towns: { id: number; name: string }[]; faith: string; view: View | null;
  /** Other governed towns nearby, with their buildings. Sent once a year, null in between. */ near: { id: number; rev: number; b: [t: number, x: number, y: number, k: number, site: number][]; road: number[] }[] | null; forces: Force[]; offers: Offer[]; /** soldiers the realm's armoury can arm, null where weapons play no part */ armoury: number | null; /** units waiting in reserve by kind, null where armies are all of one kind */ park: number[] | null; supply: boolean }
export type Ask =
  | { m: 'new'; cfg: WorldConfig; cmds: Command[] } | { m: 'load'; code: string } | { m: 'adopt'; seed: Seed }
  | { m: 'go'; year: number; tick?: number; me?: number; pick: Pick; ev: number; rows: number; ms: number; mark?: boolean } | { m: 'insert'; cmds: Command[] } | { m: 'live'; on: boolean } | { m: 'command'; cmds: Command[] }
  | { m: 'city'; town: number; n: number; tick?: number; me?: number; ms: number; seen: number; pick: Pick; ev: number; rows: number } | { m: 'settle'; sub: number }
  | { m: 'fork'; year: number; cmds: Command[] } | { m: 'planet'; cfg: PlanetConfig } | { m: 'luck'; seed: Seed; a: Command[]; b: Command[]; years: number; rep: number; focus: number };
export type Answer = { m: 'ready'; planet: Planet; cfg: WorldConfig; cmds: Command[]; year: number; mark: string; start: number; sub: number } | { m: 'city'; at: CityView | null } | { m: 'view'; view: View } | { m: 'seed'; seed: Seed } | { m: 'planet'; planet: Planet } | { m: 'luck'; rep: number; a: Outcome; b: Outcome } | { m: 'done'; cmds: Command[] } | { m: 'inserted'; ev: number; rows: number; back: number } | { m: 'error'; text: string };

const sqrt = Math.sqrt;
/** The same handler serves a Worker and, if workers are unavailable, the main thread. */
export function makeHost() {
  let t: Timeline | null = null;
  const detail = (S: Sim, id: number): CivDetail | null => {
    const c = S.st.civs[id]; if (!c?.alive) return null; const ts = S.townsOf(id), q = Math.max(1, c.pop), sum = new Map<string, number>(), goods = { made: [0, 0, 0, 0, 0, 0], used: [0, 0, 0, 0, 0, 0], price: [0, 0, 0, 0, 0, 0], net: [0, 0, 0, 0, 0, 0] }, jobs = [0, 0, 0, 0, 0, 0, 0], fa = new Map<number, number>(), la = new Map<string, number>(), dep = new Set<number>(), ages = [0, 0, 0]; let wood = 0, soil = 0, cells = 0;
    for (const s of ts) {
      const p = popOf(s), w = p / q; for (const [k, v] of moods(S, s, c)) sum.set(k, (sum.get(k) ?? 0) + v * w);
      for (let g = 0; g < 6; g++) { goods.made[g] += s.made[g]; goods.used[g] += s.used[g]; goods.price[g] += s.price[g] * w; goods.net[g] += s.net[g]; }
      [s.farm, s.dig, s.craft, s.trade, s.learn, s.arms].forEach((x, k) => (jobs[k] += x * w)); fa.set(s.faith, (fa.get(s.faith) ?? 0) + w); const l = S.st.langs[s.lang].name; la.set(l, (la.get(l) ?? 0) + w); ages[0] += s.kids / q; ages[1] += s.adults / q; ages[2] += s.elders / q;
      for (const i of s.cells) { cells++; wood += S.st.wood[i] / Math.max(0.05, S.planet.wood[i]); soil += S.st.soil[i]; if (S.st.dep[i]) dep.add(S.st.dep[i]); }
    }
    jobs[6] = Math.max(0, 1 - jobs.reduce((a, b) => a + b, 0));
    return { id, moods: [...sum], stress: stress(S, c), suits: GOVS.map((_, g) => suits(S, c, g)), might: might(S, c), land: { wood: Math.min(1, wood / cells), soil: soil / cells, dep: [...dep].sort((a, b) => a - b) }, goods, jobs, faiths: [...fa].sort((a, b) => b[1] - a[1]), langs: [...la].sort((a, b) => b[1] - a[1]), ages };
  };
  let kept: { key: string; at: ReturnType<typeof haven> } = { key: '', at: null }; const shore = (S: Sim, c: Civ) => { const key = `${c.id}.${S.st.year}.${c.towns}`; if (kept.key !== key) kept = { key, at: haven(S, c) }; return kept.at; };
  const play = (S: Sim, T: Timeline, me = -1, them = -1): GameView | null => {
    const g = S.st.game; if (!g) return null; const c = S.st.civs[me], o = S.st.civs[them], levy: Record<number, number> = {}; if (c?.alive) for (const t of S.townsOf(me)) levy[t.id] = levyMax(S, t); let mind: GameView['mind'] = null;
    if (c?.alive && o?.alive && c !== o && S.peek(me, them)?.met) { const r = S.rel(me, them), one = (k: Deal) => { const b = barred(S, c, o, r, k), [ok, why] = judge(S, o, c, k, k === 'tribute' ? 0.05 : 0); return { ok, why: b ?? why, open: !b }; }; mind = { trade: one('trade'), ally: one('ally'), peace: one('peace'), tribute: one('tribute'), call: { ok: false, why: '', open: false } }; }
    const replies = S.replies.splice(0), tales = S.tales.splice(0).filter(q => q.a === me || q.b === me); return { tales, seats: g.seats, forces: g.forces, offers: g.offers, score: g.score, closed: g.closed, deals: g.deals, styles: S.st.civs.map(q => (q.alive ? style(S, q) : 0)), might: S.st.civs.map(q => (q.alive ? power(S, q) : 0)), marks: [...T.marks], replies, me: c?.alive ? { civ: me, levy, per1000: menCost(c, 1000), ship: shipCost(c, 1), cap: shipCap(c), bill: g.forces.reduce((a, f) => a + (f.civ === me ? keep(c, f) : 0), 0), fear: dread(S, c)?.o.id ?? -1, goals: S.cfg.ages ? goals(S, c).map(q => (q.key === 'towns' ? { ...q, have: S.townsOf(me).length } : q)) : null, ready: !!S.cfg.ages && ready(S, c), haven: S.cfg.ages && c.towns < 12 ? shore(S, c) : null, net: balance(S, c), years: outlook(S, c), threats: threats(S, me), eta: Object.fromEntries(g.forces.filter(f => f.civ === me && f.path.length).map(f => [f.id, eta(S, f)])) } : null, mind };
  };
  const view = (S: Sim, T: Timeline, a: Extract<Ask, { m: 'go' }>): View => {
    const st = S.st, tn = st.towns[a.pick.town], ser = T.series, civ: View['series']['civ'] = {};
    for (const k in ser.civ) { const c = ser.civ[k], skip = Math.max(0, a.rows - c.from); if (skip < c.rows.length) civ[k] = { from: c.from + skip, rows: c.rows.slice(skip) }; }
    return {
      game: play(S, T, a.me, a.pick.civ),
      year: st.year, head: T.head, sub: S === T.sim ? st.gov?.sub ?? 0 : 0, cities: st.gov?.cities.map(q => q.town) ?? [], owner: st.owner.slice(), wood: st.wood.slice(), soil: st.soil.slice(), dirt: st.dirt.slice(), dep: st.dep.slice(), towns: st.towns.filter(s => s.alive), civs: st.civs, faiths: st.faiths,
      routes: st.routes.filter(r => r.live).map(({ a: x, b: y, sea, path, flow }) => ({ a: x, b: y, sea, path, flow })), rels: Object.values(st.rels).filter(r => r.met).map(({ a: x, b: y, view: v, war, ally, trade, flow, cause, wars }) => ({ a: x, b: y, view: v, war, ally, trade, flow, cause, wars })),
      world: st.world, co2: st.co2, warm: st.warm, sea: st.sea, ghg: st.ghg, civ: detail(S, a.pick.civ), town: tn?.alive ? { id: tn.id, moods: moods(S, tn, st.civs[tn.civ]), land: landOf(S, tn), lang: st.langs[tn.lang].name } : null,
      events: T.events.slice(a.ev), evFrom: a.ev, series: { from: a.rows, years: ser.years.slice(a.rows), world: ser.world.slice(a.rows), civ }, ...(a.mark ? { mark: S.fingerprint() } : {}),
    };
  };
  return (q: Ask): Answer => {
    switch (q.m) {
      case 'new': t = new Timeline(q.cfg, q.cmds); return { m: 'ready', planet: t.sim.planet, cfg: t.cfg, cmds: t.cmds, year: 0, mark: '', start: 0, sub: 0 };
      case 'load': { const s = decode(q.code); t = new Timeline(s.cfg, s.cmds); return { m: 'ready', planet: t.sim.planet, cfg: t.cfg, cmds: t.cmds, year: s.year, mark: s.mark ?? '', start: 0, sub: s.sub ?? 0 }; }
      case 'adopt': t = new Timeline(q.seed.cfg, q.seed.cmds, q.seed); return { m: 'ready', planet: t.sim.planet, cfg: t.cfg, cmds: t.cmds, year: t.head, mark: '', start: t.start, sub: t.sim.st.gov?.sub ?? 0 };
      case 'go': { if (!t) throw new Error('no world'); if (q.tick !== undefined) { t.runTo(q.tick, q.ms); return { m: 'view', view: view(t.sim, t, q) }; } if (q.year > t.head) t.advance(q.year, q.ms); const y = Math.max(t.start, Math.min(q.year, t.head)); return { m: 'view', view: view(t.at(y), t, q) }; }
      case 'command': for (const c of q.cmds) t!.command(c); return { m: 'done', cmds: q.cmds };
      case 'insert': return { m: 'inserted', ...t!.insert(q.cmds) };
      case 'live': t!.live = q.on; return { m: 'done', cmds: [] };
      case 'settle': t!.settle(q.sub); return { m: 'done', cmds: [] };
      case 'city': {
        const T = t!; if (q.tick !== undefined) T.runTo(q.tick, q.ms); else T.ticks(q.n, q.ms); // zero ticks still carries out orders that are due, such as founding the town in a fresh branch
        const S = T.sim, st = S.st, c = S.cityOf(q.town), w = st.year !== q.seen ? view(S, T, { m: 'go', year: st.year, me: q.me, pick: q.pick, ev: q.ev, rows: q.rows, ms: 0 }) : null; if (!c || !st.towns[q.town].alive) return { m: 'city', at: null };
        const s = st.towns[q.town], m = market(S, c), P = S.planet.pos, close = 9.5 * 1.1 * sqrt(12.566 / S.planet.n), far = (a: number, b: number) => sqrt((P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2);
        const near = w ? st.gov!.cities.filter(x => x.town !== q.town && st.towns[x.town].alive && far(st.towns[x.town].cell, s.cell) < close).map(x => ({ id: x.town, rev: x.rev, b: x.b.map(b => [b.t, b.x, b.y, b.k, b.c > 0 ? 1 : 0] as [number, number, number, number, number]), road: [...x.road.keys()].filter(i => x.road[i]) })) : null;
        return { m: 'city', at: { near, forces: st.game?.forces ?? [], offers: st.game?.offers ?? [], armoury: S.cfg.arms && st.game ? st.game.seats[s.civ]?.arms ?? 0 : null, park: S.cfg.units && st.game ? st.game.seats[s.civ]?.park ?? [] : null, supply: !!S.cfg.supply, year: st.year, head: T.head, sub: st.gov!.sub, city: c, town: s, civ: st.civs[s.civ], deps: regionDeposits(S, s), routes: m.routes, tariff: m.tariff, prices: c.stock.map((_, g) => priceOf(S, c, g)), cap: stores(S, c), grant: grantSize(S, c), lanes: st.gov!.lanes, towns: st.gov!.cities.map(x => ({ id: x.town, name: st.towns[x.town].name })), faith: st.faiths[s.faith].name, view: w } };
      }
      case 'fork': return { m: 'seed', seed: t!.seed(q.year, q.cmds) };
      case 'planet': return { m: 'planet', planet: buildPlanet(q.cfg) };
      case 'luck': return { m: 'luck', rep: q.rep, a: replicate(q.seed, q.a, q.years, q.rep, q.focus), b: replicate(q.seed, q.b, q.years, q.rep, q.focus) };
    }
  };
}

declare const WorkerGlobalScope: { new (): unknown } | undefined;
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof (WorkerGlobalScope as never)) {
  const host = makeHost();
  self.onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => { let ans: Answer; try { ans = host(e.data.ask); } catch (x) { ans = { m: 'error', text: x instanceof Error ? x.message : String(x) }; } self.postMessage({ id: e.data.id, ans }); };
}
