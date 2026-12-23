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
  private snaps: State[] = []; private past: Sim | null = null; private due = new Map<number, Command[]>();

  constructor(cfg: WorldConfig, cmds: Command[] = [], from?: Seed) {
    this.cfg = cfg; this.sim = new Sim(cfg, from?.planet, from ? structuredClone(from.state) : undefined);
    if (from) { this.events = from.events; this.series = from.series; }
    for (const c of cmds) this.add(c);
    this.events.push(...this.sim.out); this.sim.out = [];
    this.snaps.push(structuredClone(this.sim.st)); if (!from) this.record();
  }
  get head() { return this.sim.st.year; }
  /** First year this timeline can show on its own. */
  get start() { return this.snaps[0].year; }

  private add(c: Command) { this.cmds.push(c); const l = this.due.get(c.y); if (l) l.push(c); else this.due.set(c.y, [c]); }
  /** Schedule a command for next year. Only valid at the head: changing the past is what fork() is for. */
  command(c: Command) { if (c.t === 'city') { c.y = this.head; c.k = this.sim.st.gov?.sub ?? 0; this.add(c); this.sim.cityOrders(this.due.get(c.y)); this.drain(); } else { c.y = this.head + 1; this.add(c); } }
  private drain() { this.events.push(...this.sim.out); this.sim.out = []; }
  /** Move the head forward by city ticks, crossing into new years as needed. */
  ticks(n: number, ms = Infinity): void {
    const t0 = performance.now(); this.sim.cityOrders(this.due.get(this.head)); for (let k = 0; k < n; k++) { if ((this.sim.st.gov?.sub ?? TICKS) >= TICKS) { this.advance(this.head + 1); continue; } this.sim.cityTick(this.due.get(this.head)?.filter(c => c.t === 'city')); if (performance.now() - t0 > ms) break; } this.drain();
  }
  /** Finish loading a save that was made part-way through a year. */
  settle(sub: number) {
    this.sim.cityOrders(this.due.get(this.head)); // the town itself may have been founded this very year
    while ((this.sim.st.gov?.sub ?? 0) < sub && this.sim.st.gov) this.sim.cityTick(this.due.get(this.head)?.filter(c => c.t === 'city')); this.sim.cityOrders(this.due.get(this.head)); this.drain();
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
      if (S.st.year % SNAP === 0) this.snaps.push(structuredClone(S.st));
      if (performance.now() - t0 > ms) break;
    }
    return S.st.year;
  }
  /** The world as it stood in some earlier year, rebuilt from the nearest snapshot. */
  at(year: number): Sim {
    if (year >= this.head) return this.sim;
    let p = this.past;
    if (!p || p.st.year > year || year - p.st.year > SNAP) {
      let s = this.snaps[0]; for (const q of this.snaps) if (q.year <= year) s = q;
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
  const m = /^CA(\d+)\.([\w-]+)$/.exec(code.trim()); if (!m) throw new Error('That is not a world code. Codes start with CA1.');
  if (Number(m[1]) !== ENGINE_VERSION) throw new Error(`This code was made by engine version ${m[1]}. This page runs version ${ENGINE_VERSION}, which would tell a different history.`);
  let raw: unknown; try { raw = JSON.parse(unb64(m[2])); } catch { throw new Error('The code is damaged or incomplete. Copy it again in full.'); }
  if (!Array.isArray(raw) || typeof raw[0] !== 'object' || !raw[0] || !Array.isArray(raw[1])) throw new Error('The code is damaged or incomplete. Copy it again in full.');
  const c = raw[0] as Record<string, unknown>, num = (k: string, lo: number, hi: number, d: number) => { const v = Number(c[k]); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const cfg: WorldConfig = { name: String(c.name ?? 'World').slice(0, 40), seed: num('seed', 0, 4294967295, 1) >>> 0, size: Math.round(num('size', 12, 48, 32)), ocean: num('ocean', 0.4, 0.9, 0.68), warmth: num('warmth', -12, 12, 0), wet: num('wet', 0.4, 1.8, 1), relief: num('relief', 0.2, 2.5, 1), peoples: Math.round(num('peoples', 1, 12, 6)), founders: num('founders', 100, 20000, 400), pace: num('pace', 0.25, 4, 1), conflict: num('conflict', 0, 3, 1), hazard: num('hazard', 0, 3, 1) };
  if (Array.isArray(c.culture) && c.culture.length === 6 && c.culture.every(x => Number.isFinite(x))) cfg.culture = c.culture.map(x => Math.min(1, Math.max(-1, x)));
  if (typeof c.people === 'string' && c.people) cfg.people = c.people.slice(0, 24);
  const kinds = ['pin', 'tech', 'deposit', 'disaster', 'settle', 'relation', 'ruler', 'gift', 'block', 'luck', 'city', 'colony'], cmds = (raw[1] as Command[]).filter(x => x && typeof x === 'object' && kinds.includes(x.t) && Number.isInteger(x.y) && (x.t !== 'city' || (Number.isInteger(x.k) && Number.isInteger(x.town) && Array.isArray(x.a)))).slice(0, 60000);
  return { v: ENGINE_VERSION, cfg, cmds, year: Math.min(20000, Math.max(0, Math.floor(Number(raw[2]) || 0))), mark: typeof raw[3] === 'string' ? raw[3] : '', sub: Math.min(TICKS, Math.max(0, Math.floor(Number(raw[4]) || 0))) };
}
