/**
 * A world shared between players. Every browser runs the whole simulation; only orders travel.
 *
 * Fast path: each player's latest orders ride in their presence, which is resent to newcomers and survives lost messages.
 * Lasting path: each player appends to a log only they can write, so an order's author is vouched for by the platform.
 * Clock: whoever made the world keeps its time while they are here. Without them it is the player who has been here longest, of those who
 * can store the record. With none of them here, the world sleeps. A timekeeper whose clock suddenly leaps is set aside.
 *
 * Who may speak for whom: the platform vouches for the owner of a log and for the sender of a presence, so an order is
 * taken only under that name. Guests cannot store a log. They play as "~name", and only such names may be relayed in
 * someone else's log, so no player with a log of their own can be impersonated.
 *
 * No DOM and no globals here, so tests can run several players in one process over a bad network.
 */
import type { Command } from '../engine/state.ts';

export type Order = Extract<Command, { t: 'rule' } | { t: 'city' }>;
export type Wire = [y: number, k: number, n: number, kind: 0 | 1, target: number, a: (number | string)[], p?: string];

// the small part of the platform this file relies on
export interface Snap { id: string; exists: boolean; data(): Record<string, unknown> | undefined; metadata?: { fromCache: boolean } }
export interface Query { where(f: string, op: string, v: unknown): Query; onSnapshot(next: (s: { docs: Snap[]; metadata?: { fromCache: boolean } }) => void, err?: (e: { code: string }) => void): () => void }
export interface Doc { get(): Promise<Snap>; set(d: Record<string, unknown>): Promise<void>; update(d: Record<string, unknown>): Promise<void>; delete(): Promise<void>; collection(p: string): Coll; onSnapshot(next: (s: Snap) => void, err?: (e: { code: string }) => void): () => void }
export interface Coll extends Query { doc(id?: string): Doc }
export interface Db { doc(p: string): Doc; collection(p: string): Coll }
export interface Peer { peer: string; by: string | null; isMe: boolean; sameTab: boolean; kind: string; presence: Record<string, unknown> }
export interface Room { presence(p: Record<string, unknown>): Promise<void>; peers(): readonly Peer[]; onPeers(f: (c: { peers: readonly Peer[] }) => void, err?: (e: { code: string }) => void): () => void; leave?(): Promise<void> }

export interface WorldDoc { name: string; code: string; by: string; made: number; tempo: number; tick: number; run: boolean }
export interface Clock { tick: number; at: number; run: boolean; /** seconds in a world year */ tempo: number }
export interface Person { id: string; peer: string; me: boolean; civ: number; say: string; sayAt: number; keeper: boolean; ok: boolean }
export const YEAR = 36, CHUNK = 150, CHECK = 25, LAST = 20000 * YEAR;
/** Clocks of honest players drift by moments. No honest timekeeper leaps this many ticks between two heartbeats. */
export const LEAP = 4 * YEAR;
export const guest = (id: string) => `~${id}`;

const int = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
/** Other players' data is untrusted: rebuild each order from checked parts, or drop it. `author` is who the platform says wrote it. */
export function unwire(w: unknown, author: string | null): Order | null {
  if (!Array.isArray(w)) return null; const [y, k, n, kind, target, a, p] = w; const by = typeof p === 'string' ? p : author; if (!author || !by || by.length > 80 || (by !== author && by[0] !== '~')) return null;
  if (!int(y, 0, 1e6) || !int(k, 0, YEAR - 1) || !int(n, 0, 2 ** 48) || (kind !== 0 && kind !== 1) || !int(target, 0, 1e6) || !Array.isArray(a) || a.length < 1 || a.length > 9) return null;
  for (const x of a) if (!(typeof x === 'number' ? Number.isFinite(x) : typeof x === 'string' && x.length <= 40)) return null;
  return kind === 0 ? { t: 'rule', y, k, civ: target, a: [...a], p: by, n } : { t: 'city', y, k, town: target, a: [...a], p: by, n };
}
export const wire = (o: Order, relay = false): Wire => { const w: Wire = [o.y, o.k, o.n ?? 0, o.t === 'rule' ? 0 : 1, o.t === 'rule' ? o.civ : o.town, o.a]; if (relay) w.push(o.p!); return w; };
const key = (o: Order) => `${o.p}#${o.n}`;

export class Shared {
  id: string; /** who I am to the platform */ who: string; /** who I am in the world */ uid: string; db: Db | null; room: Room | null; canWrite: boolean; now: () => number;
  clock: Clock; doc: WorldDoc; keeper = false; people: Person[] = []; ended = false;
  /** new orders for the simulation */ onOrders: (o: Order[]) => void = () => {}; onChange: () => void = () => {}; onTrouble: (code: string) => void = () => {};
  private t0: number; private seen = new Map<string, Order>(); private mine: Order[] = []; private seq = 0; private tab: number; private offs: (() => void)[] = []; private followed = new Set<string>(); private relayed: Order[] = []; private saved = new Set<string>(); private chunk: Wire[] = []; private part = 0; private dirty = false; private writing = false; private civ = -1; private said: [string, number] | null = null; private mark: [number, string] | null = null; private checked = 0;
  /** other players' latest fingerprints, by year */ marks = new Map<string, [number, string]>();

  constructor(o: { id: string; uid: string; db: Db | null; room: Room | null; canWrite: boolean; doc: WorldDoc; tab: number; now?: () => number }) {
    this.id = o.id; this.who = o.uid; this.uid = o.canWrite ? o.uid : guest(o.uid); this.db = o.db; this.room = o.room; this.canWrite = o.canWrite; this.doc = o.doc; this.now = o.now ?? (() => Date.now()); this.tab = o.tab; this.t0 = this.now(); this.clock = { tick: o.doc.tick, at: this.now(), run: false, tempo: o.doc.tempo }; this.checked = Math.floor(o.doc.tick / YEAR / CHECK);
  }
  /** Current world time in ticks. */
  tick(): number { const c = this.clock; return c.run ? c.tick + ((this.now() - c.at) / 1000) * (YEAR / c.tempo) : c.tick; }
  private setClock(tick: number, run = this.clock.run, tempo = this.clock.tempo) { this.clock = { tick, at: this.now(), run, tempo }; }
  get orders(): Order[] { return [...this.seen.values()]; }

  /** Read every player's log. Resolves when all known logs have answered, or after `wait` ms with what there is. */
  async load(wait = 10000): Promise<void> {
    if (!this.db) return; const db = this.db; if (this.canWrite) try { await this.list(); } catch (e) { if ((e as { code?: string }).code === 'invalid_argument') { this.canWrite = false; this.uid = guest(this.who); } } // find out now whether I can store anything
    return new Promise(done => {
      let open = 1, fin = false; const end = () => { if (--open <= 0 && !fin) { fin = true; done(); } }; setTimeout(() => { if (!fin) { fin = true; done(); } }, wait);
      const fail = (e: { code: string }) => { this.onTrouble(e.code); end(); }; let first = true;
      this.offs.push(db.collection('logs').onSnapshot(s => { for (const d of s.docs) { const w = d.data()?.w as Record<string, unknown> | undefined; if (!w || !(this.id in w) || this.followed.has(d.id)) continue; this.followed.add(d.id); open++; let one = true; this.offs.push(db.collection(`logs/${d.id}/w`).where('world', '==', this.id).onSnapshot(q => { const got: Order[] = []; for (const x of q.docs) { const list = x.data()?.o; if (Array.isArray(list)) for (const z of list) { const o = unwire(z, d.id); if (o) { this.saved.add(key(o)); got.push(o); } } } this.take(got); if (one && !q.metadata?.fromCache) { one = false; end(); } }, fail)); } if (first && !s.metadata?.fromCache) { first = false; end(); } }, fail));
    });
  }
  /** Meet whoever is here and agree on the time. */
  start() {
    if (this.room) { this.offs.push(this.room.onPeers(c => this.meet(c.peers), e => { if (e.code !== 'invalid_argument') { this.room = null; this.onTrouble(e.code); } })); this.tell(); } let last = 0; for (const o of this.seen.values()) last = Math.max(last, o.y * YEAR + o.k + 1); if (this.canWrite && !this.others().some(p => p.presence.ro !== true)) this.setClock(Math.min(LAST, Math.max(this.doc.tick, Math.min(last, this.doc.tick + 2 * CHECK * YEAR))), this.doc.run); this.elect();
  }
  private others() { return (this.room?.peers() ?? []).filter(p => !p.sameTab && p.kind === 'viewer' && typeof p.presence.t0 === 'number'); }
  private meet(peers: readonly Peer[]) {
    const got: Order[] = []; this.people = []; for (const p of peers) {
      if (p.kind !== 'viewer') continue; const q = p.presence; if (!p.sameTab && typeof q.t0 !== 'number') continue; const id = p.by ?? '', as = q.ro === true ? guest(id) : id; if (!p.sameTab && Array.isArray(q.o) && id) for (const w of q.o.slice(0, 60)) { const o = unwire(w, as); if (o && o.p === as) got.push(o); }
      const m = q.m; if (!p.sameTab && Array.isArray(m) && int(m[0], 0, 1e6) && typeof m[1] === 'string') this.marks.set(p.peer, [m[0], m[1].slice(0, 20)]); const s = q.say; this.people.push({ id, peer: p.peer, me: p.sameTab, civ: int(q.civ, 0, 1e6) ? q.civ : -1, say: Array.isArray(s) && typeof s[0] === 'string' ? s[0].slice(0, 200) : '', sayAt: Array.isArray(s) && typeof s[1] === 'number' ? s[1] : 0, keeper: false, ok: true });
    }
    this.take(got); if (this.keeper) for (const p of peers) if (p.presence.ro === true && !p.sameTab) this.relay(got.filter(o => p.by && o.p === guest(p.by))); this.elect(); this.follow(peers); this.onChange();
  }
  /** Players whose clock leapt. They no longer keep time for me. */
  private aside = new Set<string>();
  /** The founder keeps the time, else whoever has been here longest of those who can store the record. The platform vouches for who is who, but how long someone has been here is only their own word. */
  private elect() { const me = (this.room?.peers() ?? []).find(p => p.sameTab)?.peer ?? '~'; const rank = (by: string | null, t0: number) => (by !== null && by === this.doc.by ? -1 : Math.max(this.doc.made || 0, t0)); let best = this.canWrite ? me : '', bt = this.canWrite ? rank(this.who, this.t0) : Infinity, mine = this.canWrite; for (const p of this.others()) { if (p.presence.ro === true || this.aside.has(p.peer)) continue; const t = rank(p.by, p.presence.t0 as number); if (t < bt || (t === bt && p.peer < best)) { bt = t; best = p.peer; mine = false; } } const was = this.keeper; this.keeper = mine; for (const p of this.people) p.keeper = p.peer === best || (mine && p.me); if (!best && this.clock.run) this.setClock(this.tick(), false); if (mine && !was) this.beat(); }
  private follow(peers: readonly Peer[]) { if (this.keeper) return; const k = this.people.find(p => p.keeper), c = peers.find(p => p.peer === k?.peer)?.presence.c; if (!Array.isArray(c) || typeof c[0] !== 'number' || !(c[0] >= 0 && c[0] <= LAST) || typeof c[2] !== 'number' || !(c[2] >= 1 && c[2] <= 600)) return; if (c[3] === this.heard) return; const met = this.kept === k!.peer; this.kept = k!.peer; this.heard = c[3]; const off = c[0] - this.tick(); if (met && Math.abs(off) > LEAP) { this.aside.add(k!.peer); this.elect(); return; } this.setClock(Math.abs(off) > 24 || !this.clock.run ? c[0] : this.tick() + off * 0.35, c[1] === 1, c[2]); }
  private heard: unknown = null; private kept = '';
  /** The keeper's heartbeat. Call about once a second. */
  beat() {
    if (this.ended) return; this.pulse++; const fresh = this.mine[this.mine.length - 1]; if (fresh && this.pulse % 3 === 0 && (this.now() - this.sent < 20000 || (!this.canWrite && this.mine.slice(-40).some(o => !this.saved.has(key(o)))))) this.tell(); // say it again until it has surely been heard
    if (this.keeper) { this.setClock(this.tick()); void this.room?.presence({ c: [Math.round(this.clock.tick * 100) / 100, this.clock.run ? 1 : 0, this.clock.tempo, this.now()] }).catch(() => {}); const n = Math.floor(this.clock.tick / YEAR / CHECK); if (n > this.checked) { this.checked = n; this.save(); } } else if (!this.others().length) this.elect();
  }
  /** Remember how far the world has come. Written only when something really changed. */
  save() { if (!this.db || !this.canWrite) return; void this.db.doc(`worlds/${this.id}`).update({ tick: Math.floor(this.tick()), run: this.clock.run, tempo: this.clock.tempo }).catch(e => this.onTrouble((e as { code: string }).code)); }
  /** Pause, resume or change pace. Only the keeper can. */
  pace(run: boolean, tempo = this.clock.tempo) { if (!this.keeper) return false; this.setClock(this.tick(), run, tempo); this.beat(); this.save(); return true; }

  /** Send an order. It takes effect at the next tick, here and everywhere. */
  give(o: { t: 'rule'; civ: number; a: (number | string)[] } | { t: 'city'; town: number; a: (number | string)[] }): Order {
    const at = Math.floor(this.tick()) + 1, n = this.tab * 100000 + ++this.seq, x = { ...o, y: Math.floor(at / YEAR), k: at % YEAR, p: this.uid, n } as Order; this.seen.set(key(x), x); this.mine.push(x); this.sent = this.now(); this.tell(); this.keep(x); this.onOrders([x]); return x;
  }
  private take(list: Order[]) { const fresh = list.filter(o => !this.seen.has(key(o))); if (!fresh.length) return; for (const o of fresh) this.seen.set(key(o), o); this.onOrders(fresh); }
  /** Put my recent orders, civilization and words where everyone can see them. */
  private tell() { if (!this.room) return; let o = this.mine.slice(-40).map(q => wire(q)); while (o.length && JSON.stringify(o).length > 2900) o = o.slice(Math.ceil(o.length / 8)); void this.room.presence({ t0: this.t0, civ: this.civ, ro: !this.canWrite, o, m: this.mark, say: this.said }).catch(() => {}); }
  setCiv(c: number) { if (c !== this.civ) { this.civ = c; this.tell(); } }
  say(text: string) { this.said = [text.slice(0, 200), this.now()]; this.tell(); }
  setMark(y: number, m: string) { if (this.mark?.[0] !== y || this.mark[1] !== m) { this.mark = [y, m]; this.tell(); } }

  // --- my log, one write at a time
  private relay(list: Order[]) { for (const o of list) if (!this.saved.has(key(o))) { this.saved.add(key(o)); this.relayed.push(o); this.push(wire(o, true)); } }
  private keep(o: Order) { if (this.db && this.canWrite) { this.saved.add(key(o)); this.push(wire(o)); } }
  private push(w: Wire) { if (!this.db || !this.canWrite) return; if (this.chunk.length >= CHUNK && !this.dirty) { this.chunk = []; this.part++; } this.chunk.push(w); this.dirty = true; void this.flush(); }
  private async flush() {
    if (this.writing || !this.db) return; this.writing = true; try { while (this.dirty) { this.dirty = false; await this.list(); await this.db.doc(`logs/${this.who}`).collection('w').doc(`${this.id}.${this.tab}.${this.part}`).set({ world: this.id, o: JSON.parse(JSON.stringify(this.chunk)) }); } } catch (e) { const code = (e as { code?: string }).code ?? 'unavailable'; if (code === 'unavailable' || code === 'resource_exhausted') { this.dirty = true; setTimeout(() => void this.flush(), 1500 + (this.tab % 1000)); } else this.onTrouble(code === 'invalid_argument' ? 'unwritten' : code); } finally { this.writing = false; }
  }
  /** Tell others that I have a log for this world. */
  private async list() { if (this.listed || !this.db) return; const mine = this.db.doc(`logs/${this.who}`), s = await mine.get(), w = (s.data()?.w as Record<string, number>) ?? {}; if (!(this.id in w)) await mine.set({ w: { ...w, [this.id]: this.doc.made } }); this.listed = true; }
  private listed = false; private pulse = 0; private sent = 0;
  /** True once everything I ordered is stored. */
  get settled() { return !this.dirty && !this.writing; }
  end() { if (this.ended) return; if (this.keeper) this.save(); this.ended = true; for (const f of this.offs) f(); this.offs = []; void this.room?.leave?.().catch(() => {}); }
}
