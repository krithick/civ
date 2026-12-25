import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';
import { unit } from '../src/engine/dmath.ts';
import { Shared, unwire } from '../src/ui/net.ts';
import type { Coll, Db, Doc, Peer, Query, Room, Snap, WorldDoc } from '../src/ui/net.ts';

const cfg: WorldConfig = { ...DEFAULT_CONFIG, seed: 11, size: 14, peoples: 6, founders: 2000, play: { start: 1 } };

/** A server, a clock and a post office that is slow, jumbled and sometimes loses the mail. */
class Net {
  t = 1e6; q: { at: number; f: () => void }[] = []; store = new Map<string, Record<string, unknown>>(); watch: { who: string; hit: (path: string) => boolean; fire: () => void }[] = []; seats: { peer: Peer; hear: (() => void) | null; on: boolean }[] = []; dice = 0; loss = 0.15; lag = 900;
  rnd() { return unit(77, ++this.dice); }
  later(ms: number, f: () => void) { this.q.push({ at: this.t + ms, f }); }
  async run(ms: number) { this.t += ms; for (let k = 0; k < 6; k++) { const due = this.q.filter(x => x.at <= this.t); this.q = this.q.filter(x => x.at > this.t); for (const x of due) x.f(); await new Promise(r => setImmediate(r)); if (!due.length) break; } }
  put(path: string, d: Record<string, unknown> | null) { if (d) this.store.set(path, JSON.parse(JSON.stringify(d))); else this.store.delete(path); for (const w of this.watch) if (w.hit(path)) this.later(60 + this.rnd() * this.lag, w.fire); }
  db(who: string, write: boolean): Db {
    const net = this, snap = (p: string): Snap => ({ id: p.split('/').pop()!, exists: net.store.has(p), data: () => net.store.get(p), metadata: { fromCache: false } });
    const sent = <T>(f: () => T) => new Promise<T>((ok, no) => net.later(40 + net.rnd() * net.lag, () => { try { ok(f()); } catch (e) { no(e); } }));
    const guard = (p: string) => { if (!write || (p.startsWith('logs/') && p.split('/')[1] !== who)) throw { code: 'invalid_argument', message: p }; };
    const doc = (p: string): Doc => ({ get: () => sent(() => snap(p)), set: d => sent(() => { guard(p); net.put(p, d); }), update: d => sent(() => { guard(p); net.put(p, { ...net.store.get(p), ...d }); }), delete: () => sent(() => net.put(p, null)), collection: c => coll(`${p}/${c}`), onSnapshot: f => { const w = { who, hit: (x: string) => x === p, fire: () => f(snap(p)) }; net.watch.push(w); net.later(50, w.fire); return () => { net.watch = net.watch.filter(z => z !== w); }; } });
    const query = (p: string, test: (d: Record<string, unknown>) => boolean): Query => ({ where: (f, _o, v) => query(p, d => test(d) && d[f] === v), onSnapshot: f => { const here = (x: string) => x.startsWith(p + '/') && x.split('/').length === p.split('/').length + 1, w = { who, hit: here, fire: () => f({ docs: [...net.store.keys()].filter(x => here(x) && test(net.store.get(x)!)).sort().map(snap), metadata: { fromCache: false } }) }; net.watch.push(w); net.later(50 + net.rnd() * net.lag, w.fire); return () => { net.watch = net.watch.filter(z => z !== w); }; } });
    const coll = (p: string): Coll => ({ ...query(p, () => true), doc: id => doc(`${p}/${id}`) }); return { doc, collection: coll };
  }
  room(who: string, tab: string): Room & { drop(on: boolean): void } {
    const net = this, me = { peer: { peer: `${who}-${tab}`, by: who, isMe: true, sameTab: true, kind: 'viewer', presence: {} } as Peer, hear: null as (() => void) | null, on: true }; net.seats.push(me);
    const seen = new Map<string, Record<string, unknown>>(), tell = () => { for (const s of net.seats) if (s !== me && s.on && me.on && net.rnd() > net.loss) { const p = me.peer.presence; net.later(30 + net.rnd() * net.lag, () => { s.hear && (s as { box?: Map<string, Record<string, unknown>> }).box?.set(me.peer.peer, p); s.hear?.(); }); } }; (me as { box?: typeof seen }).box = seen;
    const peers = () => [me.peer, ...net.seats.filter(s => s !== me && s.on && seen.has(s.peer.peer)).map(s => ({ ...s.peer, isMe: s.peer.by === who, sameTab: false, presence: seen.get(s.peer.peer)! }))];
    return { presence: async p => { me.peer = { ...me.peer, presence: { ...me.peer.presence, ...JSON.parse(JSON.stringify(p)) } }; tell(); me.hear?.(); }, peers, onPeers: f => { me.hear = () => f({ peers: peers() }); net.later(20, me.hear); for (const s of net.seats) if (s !== me && s.on) { const p = s.peer.presence; net.later(100 + net.rnd() * net.lag, () => { seen.set(s.peer.peer, p); me.hear?.(); }); } return () => { me.hear = null; }; }, leave: async () => { me.on = false; for (const s of net.seats) s.hear?.(); }, drop: on => { me.on = on; for (const s of net.seats) s.hear?.(); if (on) tell(); } };
  }
}

/** One browser: its own copy of the world and its own link to the others. */
class Player {
  T: Timeline; net: Shared; back = 0; civ = -1; room: ReturnType<Net['room']>; N: Net; who: string; away = false; ready = false;
  constructor(N: Net, who: string, doc: WorldDoc, tab: number, write = true) { this.N = N; this.who = who; this.T = new Timeline(cfg); this.room = N.room(who, String(tab)); this.net = new Shared({ id: 'w1', uid: who, db: N.db(who, write), room: this.room, canWrite: write, doc, tab, now: () => N.t }); this.net.onOrders = o => { if (this.ready) this.back = Math.max(this.back, this.T.insert(o.map(x => structuredClone(x))).back); }; }
  async join() { const p = this.net.load(500); for (let k = 0; k < 40; k++) await this.N.run(100); await p; this.net.start(); for (let k = 0; k < 20; k++) await this.N.run(100); this.T.insert(this.net.orders.map(x => structuredClone(x))); this.ready = true; this.T.live = true; this.T.runTo(Math.floor(this.net.tick())); }
  turn() { if (!this.away && this.ready) this.T.runTo(Math.floor(this.net.tick())); }
  rule(...a: (number | string)[]) { this.net.give({ t: 'rule', civ: this.civ, a }); }
}

test('players on a bad network all end up in the same world', async () => {
  const N = new Net(), doc: WorldDoc = { name: 'Test', code: '', by: 'ann', made: 1, tempo: 6, tick: 0, run: true }; N.store.set('worlds/w1', { ...doc });
  const ann = new Player(N, 'ann', doc, 1), bob = new Player(N, 'bob', doc, 2), gus = new Player(N, 'gus', doc, 3, false); await ann.join(); await bob.join(); await gus.join(); const all = [ann, bob, gus]; let cat: Player | null = null;
  assert.ok(ann.net.keeper, 'the first one here keeps time'); assert.equal(bob.net.keeper, false); all.forEach((p, i) => { p.civ = i; p.rule('claim'); });
  const sec = async (s: number, each?: (k: number) => void) => { for (let k = 0; k < s * 5; k++) { await N.run(200); if (k % 5 === 0) for (const p of all) p.net.beat(); for (const p of all) p.turn(); each?.(k); } };
  await sec(30); for (const p of all) assert.equal(p.T.sim.st.game!.seats.filter(s => s.p).length, 3, `${p.who} sees three rulers`);
  // everyone gives orders at once, for a long while
  const act = (p: Player, k: number) => { const S = p.T.sim, g = S.st.game!, r = Math.floor(N.rnd() * 9), t = S.townsOf(p.civ)[0], o = Math.floor(N.rnd() * S.st.civs.length), f = g.forces.filter(x => x.civ === p.civ)[0]; if (!t) return; if (r === 0) p.rule('tax', Math.round(N.rnd() * 30) / 100); else if (r === 1) p.rule('offer', o, ['trade', 'ally', 'peace', 'tribute'][k % 4], 0.05); else if (r === 2) p.rule('raise', t.id, 200 + k); else if (r === 3 && f) p.rule('march', f.id, S.st.towns[Math.floor(N.rnd() * S.st.towns.length)].cell); else if (r === 4) p.rule('law', k % 7, k % 3); else if (r === 5) p.rule('war', o); else if (r === 6) { const q = g.offers.find(x => x.to === p.civ); if (q) p.rule('answer', q.id, k % 2); } else if (r === 7) p.net.give({ t: 'city', town: t.id, a: ['charter', 0] }); else p.net.give({ t: 'city', town: t.id, a: ['r', 20 + k % 20, 20, 20 + k % 20, 40, 1] }); };
  await sec(100, k => { if (k % 4 === 0) act(all[Math.floor(N.rnd() * all.length)], k); });
  // the timekeeper's connection drops for a while; another takes over and the world goes on
  const y0 = bob.T.head; ann.away = true; ann.room.drop(false); await sec(40, k => { if (k % 5 === 0) act(all[1 + (k % 2)], k); }); assert.ok(bob.T.head > y0 + 3, 'time did not stop'); ann.room.drop(true); ann.away = false;
  // someone new arrives and replays everything
  cat = new Player(N, 'cat', doc, 4); await cat.join(); cat.civ = 3; cat.rule('claim'); all.push(cat); await sec(60, k => { if (k % 5 === 0) act(all[Math.floor(N.rnd() * all.length)], k); });
  // quiet: let the last letters arrive, then compare the same moment everywhere
  N.loss = 0; for (const p of all) p.net.say('done'); await sec(25); const last = Math.max(...all.map(p => p.T.tick)); for (const p of all) p.T.runTo(last);
  const marks = all.map(p => p.T.sim.fingerprint()), given = new Set(all.flatMap(p => p.net.orders.map(o => `${o.p}#${o.n}`))).size; assert.deepEqual(marks, marks.map(() => marks[0]), `worlds differ after ${given} orders`); assert.ok(given > 150, `${given} orders`); assert.ok(all.some(p => p.back > 0), 'some orders really were late'); assert.equal(cat.T.sim.st.game!.seats[3].p, 'cat');
  // and a stranger who only has the database sees the same, the guest's orders included
  const eve = new Player(N, 'eve', doc, 9); eve.room.drop(false); const p = eve.net.load(500); for (let k = 0; k < 60; k++) await N.run(100); await p; eve.T.insert(eve.net.orders.map(x => structuredClone(x))); eve.T.runTo(last); assert.equal(eve.T.sim.fingerprint(), marks[0], 'the log alone rebuilds the world'); assert.ok(eve.net.orders.some(o => o.p === '~gus'), 'the guest’s orders were kept for them');
});

test('orders arriving in any order give one world', () => {
  const mk = () => [1, 2, 3, 4, 5, 6].flatMap(i => [{ t: 'rule' as const, y: 4 + i, k: i * 3, civ: i % 3, p: `p${i % 3}`, n: i, a: i < 4 ? ['claim'] : ['tax', i / 40] }]), end = 20 * 36 + 5, a = new Timeline(cfg), b = new Timeline(cfg), c = new Timeline(cfg);
  a.live = b.live = c.live = true; a.insert(mk()); a.runTo(end); b.runTo(end); for (const o of mk().reverse()) b.insert([o]); c.runTo(9 * 36); c.insert(mk()); c.runTo(end); assert.equal(b.sim.fingerprint(), a.sim.fingerprint()); assert.equal(c.sim.fingerprint(), a.sim.fingerprint()); assert.deepEqual(b.events.map(e => e.txt), a.events.map(e => e.txt), 'history is rewritten too, not doubled'); assert.deepEqual(b.series.years, a.series.years); b.insert(mk()); assert.equal(b.sim.fingerprint(), a.sim.fingerprint(), 'repeats are ignored');
});

test('nobody can give orders for a realm they do not rule', () => {
  const T = new Timeline(cfg); T.runTo(36 * 60); const S = T.sim; let n = 0; const go = (p: string, civ: number, ...a: (number | string)[]) => { S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ, a, p, n: ++n }); return S.replies[0]?.why ?? null; };
  assert.equal(go('ann', 0, 'claim'), null); assert.match(go('bob', 0, 'claim')!, /Another player/); const tax = S.st.civs[0].tax; assert.match(go('bob', 0, 'tax', 0.6)!, /do not rule/); assert.equal(S.st.civs[0].tax, tax); assert.match(go('', 1, 'claim')!, /Sign in/); assert.equal(go('ann', 0, 'tax', 0.31), null); assert.equal(S.st.civs[0].tax, 0.31);
  S.replies.length = 0; T.command({ t: 'city', y: 0, k: 0, town: S.townsOf(1)[0].id, a: ['charter', 0], p: 'ann', n: 90 }); assert.match(S.replies[0].why, /do not rule this town/); const old = S.st.civs[1].tech.slice(); T.command({ t: 'tech', y: 0, civ: 1, tech: 30, on: true }); T.advance(T.head + 1); assert.equal(S.st.civs[1].tech[30], old[30], 'no miracles in a shared world');
  for (const bad of [['war', 99], ['war', 0], ['raise', 9999, 5], ['march', 1, -4], ['offer', 1, 'nonsense'], ['law', 9, 9], ['budget', 7, 1], ['gov', 44], ['colony', 1e9], ['answer', 5, 1], ['split', 3, 1, 1], ['what'], []]) assert.ok(go('ann', 0, ...(bad as never[])), `refuses ${JSON.stringify(bad)}`);
});

test('orders from the wire are rebuilt from checked parts', () => {
  assert.deepEqual(unwire([5, 3, 7, 0, 2, ['tax', 0.2]], 'ann'), { t: 'rule', y: 5, k: 3, civ: 2, a: ['tax', 0.2], p: 'ann', n: 7 });
  assert.equal(unwire([5, 3, 7, 0, 2, ['tax', 0.2], 'bob'], 'ann'), null, 'ann cannot sign for bob'); assert.equal(unwire([5, 3, 7, 0, 2, ['tax', 0.2], '~gus'], 'ann')!.p, '~gus', 'a guest may be relayed');
  for (const w of [null, 5, [], [5, 36, 7, 0, 2, ['x']], [5, 3, 7, 2, 2, ['x']], [5.5, 3, 7, 0, 2, ['x']], [5, 3, 7, 0, 2, [{}]], [5, 3, 7, 0, 2, ['x'.repeat(99)]], [5, 3, 7, 0, 2, [NaN]], [5, 3, 7, 0, 2, new Array(20).fill(1)], [5, 3, -1, 0, 2, ['x']]]) assert.equal(unwire(w, 'ann'), null, JSON.stringify(w)); assert.equal(unwire([5, 3, 7, 0, 2, ['x']], null), null);
});

test('a hostile record cannot forge orders, steal names or drag the clock away', async () => {
  const N = new Net(), doc: WorldDoc = { name: 'Test', code: '', by: 'ann', made: 1, tempo: 6, tick: 360, run: true }; N.lag = 50; N.loss = 0; N.store.set('worlds/w1', { ...doc }); N.store.set('logs/mal', { w: { w1: 1 } });
  N.store.set('logs/mal/w/w1.1.0', { world: 'w1', o: [[900000, 0, 1, 0, 2, ['tax', 0.1]], [10, 5, 2, 0, 0, ['leave'], 'ann'], [10, 6, 3, 0, 0, ['tax', 0.6], 'ann'], [10, 7, 4, 0, 0, ['tax', 0.6]], 'junk', { y: 1 }] });
  const ann = new Player(N, 'ann', doc, 1); await ann.join(); ann.civ = 0; assert.ok(ann.net.keeper); assert.ok(ann.net.tick() < 360 + 60 * 36, `clock at ${ann.net.tick()}`); assert.deepEqual([...new Set(ann.net.orders.map(o => o.p))], ['mal'], 'only orders in their own name survive');
  ann.rule('claim'); for (let k = 0; k < 40; k++) { await N.run(200); ann.turn(); } assert.equal(ann.T.sim.st.game!.seats[0].p, 'ann'); assert.notEqual(ann.T.sim.st.civs[0].tax, 0.6);
  // a guest alone: the world waits, and says so by standing still
  const M = new Net(); M.lag = 50; M.store.set('worlds/w1', { ...doc }); const gus = new Player(M, 'gus', doc, 2, false); await gus.join(); const t = gus.net.tick(); for (let k = 0; k < 30; k++) { await M.run(200); gus.net.beat(); } assert.equal(gus.net.keeper, false); assert.equal(gus.net.tick(), t); assert.equal(gus.net.uid, '~gus');
  // someone who can keep the record arrives, and time moves for both
  const bob = new Player(M, 'bob', doc, 3); await bob.join(); for (let k = 0; k < 30; k++) { await M.run(200); bob.net.beat(); gus.net.beat(); } assert.ok(bob.net.keeper); assert.ok(gus.net.tick() > t + 20, 'time runs again'); assert.ok(Math.abs(gus.net.tick() - bob.net.tick()) < 6);
});

test('the founder keeps the clock, a claim to have been here longest does not take it, and a clock that leaps is set aside', async () => {
  const N = new Net(), doc: WorldDoc = { name: 'Test', code: '', by: 'ann', made: 1000, tempo: 6, tick: 360, run: true }; N.lag = 40; N.loss = 0; N.store.set('worlds/w1', { ...doc }); const run = async (ps: Player[], n: number) => { for (let k = 0; k < n; k++) { await N.run(200); for (const p of ps) p.net.beat(); } };
  const mal = new Player(N, 'mal', doc, 1); await mal.join(); await run([mal], 5); assert.ok(mal.net.keeper, 'alone, anyone who can write keeps time'); const cat = new Player(N, 'cat', doc, 2); await cat.join(); await run([mal, cat], 8); assert.equal(cat.net.keeper, false);
  const was = cat.net.tick(); (mal.net as unknown as { clock: { tick: number } }).clock.tick += 9000; await run([mal, cat], 8); assert.ok(cat.net.tick() - was < 200, `the leap is not followed: ${cat.net.tick() - was}`); assert.ok(cat.net.keeper, 'and the next one takes over');
  const ann = new Player(N, 'ann', doc, 3); await ann.join(); (mal.net as unknown as { t0: number }).t0 = 1; mal.net.setCiv(5); await run([mal, cat, ann], 10); assert.ok(ann.net.keeper, 'the founder keeps time as soon as they are here'); assert.equal(cat.net.keeper, false); assert.equal(cat.net.people.find(p => p.keeper)?.id, 'ann');
});
