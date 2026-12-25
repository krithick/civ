/** A history you can rewind, branch and replay. World = (config, commands); snapshots only make it fast. */
import { Sim, ENGINE_VERSION } from './sim.ts';
import type { Planet } from './planet.ts';
import { hash } from './dmath.ts';
import { TICKS } from './citydata.ts';
import type { Civ, Command, HistoryEvent, State, WorldConfig } from './state.ts';

export const SNAP = 50, ROW = 5;
export const CIV_METRICS = ['pop', 'gdp', 'tech', 'towns', 'happy', 'stab', 'gini', 'school', 'urban', 'army', 'psi', 'science'] as const;
export const WORLD_METRICS = ['pop', 'gdp', 'co2', 'warm', 'wood', 'soil', 'bio', 'urban', 'wars', 'civs', 'dirt', 'towns'] as const;
export interface Series { years: number[]; world: number[][]; civ: Record<number, { from: number; rows: number[][] }> }
export interface Seed { cfg: WorldConfig; cmds: Command[]; planet: Planet; state: State; events: HistoryEvent[]; series: Series }

const civRow = (c: Civ) => [c.pop, c.gdp / Math.max(1, c.pop), c.tech.reduce((a, b) => a + b, 0), c.towns, c.happy, c.stab, c.gini, c.school, c.urban, c.army, c.psi, c.science].map(x => +x.toPrecision(5));

export class Timeline {
  cfg: WorldConfig; sim: Sim; cmds: Command[] = []; events: HistoryEvent[] = []; series: Series = { years: [], world: [], civ: {} };
  /** A shared world: orders arrive from elsewhere, sometimes late, and recent years stay easy to replay. */
  live = false; /** orders come from several players, so they need an agreed sequence */ shared = false; /** fingerprints of recent years, to compare with other players */ marks = new Map<number, string>();
  private snaps: { st: State; ev: number; rows: number }[] = []; private known = new Set<string>(); private past: Sim | null = null; private due = new Map<number, Command[]>();

  constructor(cfg: WorldConfig, cmds: Command[] = [], from?: Seed) {
    this.cfg = cfg; this.sim = new Sim(cfg, from?.planet, from ? structuredClone(from.state) : undefined);
    if (from) { this.events = from.events; this.series = from.series; }
    for (const c of cmds) this.add(c);
    this.events.push(...this.sim.out); this.sim.out = [];
    if (!from) this.record(); this.snap();
  }
  private snap() { this.snaps.push({ st: structuredClone(this.sim.st), ev: this.events.length, rows: this.series.years.length }); }
  get head() { return this.sim.st.year; }
  /** First year this timeline can show on its own. */
  get start() { return this.snaps[0].st.year; }
  /** Position of the head in city ticks since year 0. */
  get tick() { return this.head * TICKS + (this.sim.st.gov?.sub ?? 0); }

  private add(c: Command) {
    if ((c.t === 'rule' || c.t === 'city') && c.p) this.known.add(`${c.p}#${c.n}`); const l = this.due.get(c.y); if (!l) { this.due.set(c.y, [c]); this.cmds.push(c); return; }
    // orders of one tick run in an order every copy of the world agrees on, whatever order they arrived in
    let i = l.length; if (this.shared && (c.t === 'rule' || c.t === 'city')) while (i > 0) { const q = l[i - 1]; if ((q.t !== 'rule' && q.t !== 'city') || q.k < c.k || (q.k === c.k && ((q.p ?? '') < (c.p ?? '') || ((q.p ?? '') === (c.p ?? '') && (q.n ?? 0) <= (c.n ?? 0))))) break; i--; } l.splice(i, 0, c); this.cmds.push(c);
  }
  /** Schedule a command for next year. Only valid at the head: changing the past is what fork() is for. */
  command(c: Command) { if (c.t === 'city' || c.t === 'rule') { c.y = this.head; c.k = this.sim.st.gov?.sub ?? 0; this.add(c); this.sim.cityOrders(this.due.get(c.y)); this.drain(); } else { c.y = this.head + 1; this.add(c); } }
  private drain() { this.events.push(...this.sim.out); this.sim.out = []; }
  /** Move the head forward by city ticks, crossing into new years as needed. */
  ticks(n: number, ms = Infinity): void {
    const t0 = performance.now(); if (!this.live) this.sim.cityOrders(this.due.get(this.head)); for (let k = 0; k < n; k++) { if ((this.sim.st.gov?.sub ?? TICKS) >= TICKS) { this.advance(this.head + 1); continue; } this.sim.cityTick(this.tickOrders()); if (performance.now() - t0 > ms) break; } this.drain();
  }
  private tickOrders() { return this.due.get(this.head)?.filter(c => c.t === 'city' || c.t === 'rule'); }
  /** Move the head to an absolute tick, stopping early once `ms` is spent. */
  runTo(tick: number, ms = Infinity) {
    const t0 = performance.now(), Y = Math.floor(tick / TICKS); while (this.head < Y) { this.advance(this.head + 1); if (performance.now() - t0 > ms) return; } const g = this.sim.st.gov; if (!g) return; while (this.tick < tick && g.sub < TICKS) { this.sim.cityTick(this.tickOrders()); if (performance.now() - t0 > ms) break; } this.drain();
  }
  /**
   * Take in orders from other players. One that belongs to a moment already past rewinds the world to the year
   * before it and plays forward again, so every copy ends in the same place. Returns how much history still stands.
   */
  insert(cs: Command[]): { ev: number; rows: number; back: number } {
    this.shared = true; let from = Infinity; const at = this.tick; for (const c of cs) { if (c.t !== 'rule' && c.t !== 'city') continue; if (c.p && this.known.has(`${c.p}#${c.n}`)) continue; this.add(c); if (c.y * TICKS + c.k < at) from = Math.min(from, c.y); }
    const back = from < Infinity ? at - from * TICKS : 0; if (back) { this.rewind(from); this.runTo(at); } return { ev: this.kept.ev, rows: this.kept.rows, back };
  }
  private kept = { ev: 0, rows: 0 };
  private rewind(year: number) {
    while (this.snaps.length > 1 && this.snaps[this.snaps.length - 1].st.year > year) this.snaps.pop(); const s = this.snaps[this.snaps.length - 1]; this.past = null; for (const y of [...this.marks.keys()]) if (y > s.st.year) this.marks.delete(y);
    this.sim = new Sim(this.cfg, this.sim.planet, structuredClone(s.st)); this.events.length = s.ev; const q = this.series; q.years.length = s.rows; q.world.length = s.rows; for (const k in q.civ) { const c = q.civ[k]; if (c.from >= s.rows) delete q.civ[k]; else c.rows.length = Math.min(c.rows.length, s.rows - c.from); } this.kept = { ev: s.ev, rows: s.rows };
  }
  /** Finish loading a save that was made part-way through a year. */
  settle(sub: number) {
    this.sim.cityOrders(this.due.get(this.head)); // the town itself may have been founded this very year
    while ((this.sim.st.gov?.sub ?? 0) < sub && this.sim.st.gov) this.sim.cityTick(this.tickOrders()); this.sim.cityOrders(this.due.get(this.head)); this.drain();
  }

  private record() {
    const st = this.sim.st, w = st.world, s = this.series, i = s.years.length, cs = st.civs.filter(c => c.alive);
    s.years.push(st.year); s.world.push([w.pop, w.gdp / Math.max(1, w.pop), st.co2, st.warm, w.wood, w.soil, w.bio, w.urban, w.wars, cs.length, w.dirt, this.sim.live().length].map(x => +x.toPrecision(5)));
    for (const c of cs) (s.civ[c.id] ??= { from: i, rows: [] }).rows.push(civRow(c));
  }
  /** Run to a year, stopping early once `ms` is spent. Returns the year reached. */
  advance(to: number, ms = Infinity): number {
    const t0 = performance.now(), S = this.sim;
    while (S.st.year < to) {
      S.next(this.due); this.events.push(...S.out); S.out = [];
      if (S.st.year % ROW === 0) this.record();
      if (S.st.year % SNAP === 0 || this.live) { this.snap(); if (this.live) { this.snaps = this.snaps.filter(q => q.st.year % SNAP === 0 || q.st.year > S.st.year - 9 || q === this.snaps[0]); if (S.st.year % ROW === 0) { this.marks.set(S.st.year, S.fingerprint()); if (this.marks.size > 14) this.marks.delete(this.marks.keys().next().value!); } } }
      if (performance.now() - t0 > ms) break;
    }
    return S.st.year;
  }
  /** The world as it stood in some earlier year, rebuilt from the nearest snapshot. */
  at(year: number): Sim {
    if (year >= this.head) return this.sim;
    let p = this.past;
    if (!p || p.st.year > year || year - p.st.year > SNAP) {
      let s = this.snaps[0].st; for (const q of this.snaps) if (q.st.year <= year) s = q.st;
      p = this.past = new Sim(this.cfg, this.sim.planet, structuredClone(s));
    }
    while (p.st.year < year) p.next(this.due);
    p.out = []; return p;
  }
  /** Everything another thread needs to continue from `year` with extra commands. */
  seed(year: number, extra: Command[] = []): Seed {
    const s = this.at(year), i = this.series.years.filter(y => y <= year).length, civ: Series['civ'] = {};
    for (const k in this.series.civ) { const c = this.series.civ[k]; if (c.from < i) civ[k] = { from: c.from, rows: c.rows.slice(0, i - c.from) }; }
    return { cfg: this.cfg, cmds: [...this.cmds.filter(c => c.y <= year), ...extra], planet: this.sim.planet, state: structuredClone(s.st), events: this.events.filter(e => e.y <= year), series: { years: this.series.years.slice(0, i), world: this.series.world.slice(0, i), civ } };
  }
  fork(year: number, extra: Command[] = []): Timeline { const s = this.seed(year, extra); return new Timeline(this.cfg, s.cmds, s); }
}

// ------------------------------------------------------------------ ensembles

export interface Outcome { pop: number; wage: number; happy: number; civs: number; techs: number; wars: number; warm: number; focus: number; focusAlive: number }
export const OUTCOMES: { key: keyof Outcome; name: string }[] = [
  { key: 'pop', name: 'World population' }, { key: 'wage', name: 'Income per head' }, { key: 'happy', name: 'Happiness' }, { key: 'civs', name: 'Living civilizations' },
  { key: 'techs', name: 'Technologies known' }, { key: 'wars', name: 'Wars fought' }, { key: 'warm', name: 'Warming' }, { key: 'focus', name: 'Population of the civilization you changed' },
];
/**
 * One replicate: same start, same commands, different luck. Both branches share `rep`, so they face the same luck.
 * Luck changes only from the second year. The first year is the decision itself, and it has to happen (or be undone)
 * exactly as it did, or most replicates would compare two worlds in which it never came up.
 */
export function replicate(seed: Seed, cmds: Command[], years: number, rep: number, focus: number): Outcome {
  const S = new Sim(seed.cfg, seed.planet, structuredClone(seed.state)), y0 = S.st.year, due = new Map<number, Command[]>();
  const put = (c: Command) => { const l = due.get(c.y); if (l) l.push(c); else due.set(c.y, [c]); };
  put({ t: 'luck', y: y0 + 2, salt: hash(rep, 0xabc) }); cmds.filter(c => c.y > y0 && c.t !== 'luck').forEach(put); let wars = 0;
  for (let k = 0; k < years; k++) { S.next(due); for (const e of S.out) if (e.k === 'war' && e.data?.attacker !== undefined) wars++; S.out.length = 0; }
  const w = S.st.world, cs = S.st.civs.filter(c => c.alive), f = S.st.civs[focus];
  return { pop: w.pop, wage: w.gdp / Math.max(1, w.pop), happy: cs.reduce((a, c) => a + c.happy * c.pop, 0) / Math.max(1, w.pop), civs: cs.length, techs: w.techs, wars, warm: S.st.warm, focus: f?.alive ? f.pop : 0, focusAlive: f?.alive ? 1 : 0 };
}

// ----------------------------------------------------------------- save codes

export interface Save { v: number; cfg: WorldConfig; cmds: Command[]; year: number; mark?: string; sub?: number }
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
export const encode = (s: Omit<Save, 'v'>): string => 'CA' + ENGINE_VERSION + '.' + b64(JSON.stringify([s.cfg, s.cmds, s.year, s.mark ?? '', ...(s.sub ? [s.sub] : [])]));
/** Parse and validate a save code. Codes are pasted by people, so nothing in them is trusted. */
export function decode(code: string): Save {
  const m = /^CA(\d+)\.([\w-]+)$/.exec(code.replace(/\s+/g, '')); if (!m) throw new Error('That is not a world code. Codes start with CA1.');
  if (Number(m[1]) !== ENGINE_VERSION) throw new Error(`This code was made by engine version ${m[1]}. This page runs version ${ENGINE_VERSION}, which would tell a different history.`);
  let raw: unknown; try { raw = JSON.parse(unb64(m[2])); } catch { throw new Error('The code is damaged or incomplete. Copy it again in full.'); }
  if (!Array.isArray(raw) || typeof raw[0] !== 'object' || !raw[0] || !Array.isArray(raw[1])) throw new Error('The code is damaged or incomplete. Copy it again in full.');
  const c = raw[0] as Record<string, unknown>, num = (k: string, lo: number, hi: number, d: number) => { const v = Number(c[k]); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const cfg: WorldConfig = { name: String(c.name ?? 'World').slice(0, 40), seed: num('seed', 0, 4294967295, 1) >>> 0, size: Math.round(num('size', 12, 48, 32)), ocean: num('ocean', 0.4, 0.9, 0.68), warmth: num('warmth', -12, 12, 0), wet: num('wet', 0.4, 1.8, 1), relief: num('relief', 0.2, 2.5, 1), peoples: Math.round(num('peoples', 1, 12, 6)), founders: num('founders', 100, 20000, 400), pace: num('pace', 0.25, 4, 1), conflict: num('conflict', 0, 3, 1), hazard: num('hazard', 0, 3, 1) };
  if (Array.isArray(c.culture) && c.culture.length === 6 && c.culture.every(x => Number.isFinite(x))) cfg.culture = c.culture.map(x => Math.min(1, Math.max(-1, x)));
  if (typeof c.people === 'string' && c.people) cfg.people = c.people.slice(0, 24);
  if (Number(c.isles) > 0) cfg.isles = num('isles', 0, 1, 0); if (c.land === 'one' || c.land === 'earth') cfg.land = c.land; if (cfg.land === 'earth' && c.nations === true) cfg.nations = true; if (c.play && typeof c.play === 'object') cfg.play = { start: Math.round(Math.min(2500, Math.max(0, Number((c.play as { start?: number }).start) || 0))) }; if (cfg.play && c.arms === true) cfg.arms = true; if (cfg.arms && c.units === true) cfg.units = true; if (cfg.units && c.supply === true) cfg.supply = true; if (cfg.supply && c.ages === true && !cfg.nations) cfg.ages = true;
  const kinds = ['pin', 'tech', 'deposit', 'disaster', 'settle', 'relation', 'ruler', 'gift', 'block', 'luck', 'city', 'colony', 'rule'], cmds = (raw[1] as Command[]).filter(x => x && typeof x === 'object' && kinds.includes(x.t) && Number.isInteger(x.y) && (x.t !== 'city' || (Number.isInteger(x.k) && Number.isInteger(x.town) && Array.isArray(x.a))) && (x.t !== 'rule' || (Number.isInteger(x.k) && Number.isInteger(x.civ) && Array.isArray(x.a) && typeof x.p === 'string'))).slice(0, 60000);
  return { v: ENGINE_VERSION, cfg, cmds, year: Math.min(20000, Math.max(0, Math.floor(Number(raw[2]) || 0))), mark: typeof raw[3] === 'string' ? raw[3] : '', sub: Math.min(TICKS, Math.max(0, Math.floor(Number(raw[4]) || 0))) };
}
