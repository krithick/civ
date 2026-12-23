import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline, decode, encode } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { Settlement, WorldConfig } from '../src/engine/state.ts';
import { power } from '../src/engine/game.ts';

const cfg = (seed: number, o: Partial<WorldConfig> = {}): WorldConfig => ({ ...DEFAULT_CONFIG, seed, size: 16, peoples: 7, isles: 0.5, play: { start: 1 }, ...o });
const folk = (t: Settlement) => t.kids + t.adults + t.elders;
/** A player at the keyboard: gives an order at the present moment and says what came back. */
function seated(T: Timeline, who: string, civ: number) { let n = T.cmds.length; const give = (...a: (number | string)[]) => { const S = T.sim; S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ, a, p: who, n: ++n * 7 + who.length }); return S.replies[0]?.why ?? null; }; assert.equal(give('claim', 0), null); return give; }
/** Every number in the game layer must stay a sane number. */
function sound(T: Timeline) {
  const S = T.sim, g = S.st.game!, ids = new Set<number>(); for (const c of S.st.civs) { assert.ok(Number.isFinite(c.treasury), `${c.name} treasury ${c.treasury}`); if (c.alive) assert.ok(c.pop > 0 && c.towns > 0, `${c.name} lives without people`); } for (const t of S.st.towns) if (t.alive) assert.ok(Number.isFinite(folk(t)) && folk(t) >= 0, `town ${t.id} pop ${folk(t)}`);
  for (const f of g.forces) { assert.ok(!ids.has(f.id)); ids.add(f.id); for (const k of ['men', 'ships', 'prog', 'grit', 'siege'] as const) assert.ok(Number.isFinite(f[k]) && f[k] >= 0, `force ${f.id} ${k} ${f[k]}`); assert.ok(f.men >= 1 || f.ships > 0, 'an empty force'); assert.ok(S.st.civs[f.civ].alive, 'an army without a country'); if (!S.planet.land[f.cell]) assert.ok(f.ships > 0 || f.path.length > 0, 'an army standing on water'); }
  for (const [i, s] of g.seats.entries()) if (s.p) assert.ok(S.st.civs[i], 'a seat without a realm'); for (const o of g.offers) assert.ok(S.st.civs[o.from].alive && S.st.civs[o.to].alive, 'a letter to the dead'); for (const r of Object.values(S.st.rels)) assert.ok(!(r.war && r.ally), 'at war with an ally');
}

for (const seed of [21, 22, 23]) test(`AI rulers run world ${seed} for 1500 years by the same rules`, () => {
  const T = new Timeline(cfg(seed)); for (let y = 100; y <= 1500; y += 100) { T.advance(y); sound(T); } const k = T.events.map(e => e.k), wars = k.filter(x => x === 'war').length; assert.ok(wars > 5, `${wars} war events`); assert.ok(T.sim.st.civs.filter(c => c.alive).length >= 2, 'nobody swallows everything in a hurry'); assert.ok(T.sim.st.game!.seats.every(s => !s.p));
});

test('a treaty needs both sides, and breaking one is remembered', () => {
  const T = new Timeline(cfg(31, { isles: 0 })); T.advance(700); const S = T.sim, r = Object.values(S.st.rels).find(r => S.st.civs[r.a].alive && S.st.civs[r.b].alive && !r.war && !r.ally && !r.trade)!; assert.ok(r, 'two peoples at peace'); const a = seated(T, 'ann', r.a), b = seated(T, 'bob', r.b), rel = () => T.sim.rel(r.a, r.b);
  S.st.civs[r.a].tech.fill(1); S.st.civs[r.b].tech.fill(1); const why = a('offer', r.b, 'trade', 0); assert.equal(why, null, String(why)); assert.ok(!rel().trade, 'an offer is not yet a treaty'); const o = S.st.game!.offers.find(q => q.from === r.a && q.to === r.b)!; assert.ok(o); assert.ok(a('answer', o.id, 1), 'you cannot accept your own offer'); assert.equal(b('answer', o.id, 1), null); assert.ok(rel().trade, 'now it is');
  assert.equal(a('offer', r.b, 'ally', 0), null); b('answer', S.st.game!.offers.find(q => q.kind === 'ally' && q.to === r.b)!.id, 1); assert.ok(rel().ally); const word = () => T.sim.st.game!.seats[r.b].trust[r.a] ?? 0, trust = word(); assert.equal(a('war', r.b), null); assert.ok(rel().war && !rel().ally); assert.ok(word() < trust, `the oath-breaker is trusted less: ${trust} then ${word()}`);
});

test('an army marches, besieges and takes a town, and the realm changes hands', () => {
  const T = new Timeline(cfg(33, { isles: 0, peoples: 5 })); T.advance(600); const S = T.sim, st = S.st, near = Object.values(st.rels).filter(r => st.civs[r.a].alive && st.civs[r.b].alive).map(r => { const A = S.townsOf(r.a), B = S.townsOf(r.b); let best: { a: number; b: number; home: number; goal: (typeof B)[0]; d: number } | null = null; for (const x of A) for (const y of B) { const w = S.way(x.cell, y.cell, 0, st.civs[r.a]); if (w && w.path.length && (!best || w.path.length < best.d)) best = { a: r.a, b: r.b, home: x.id, goal: y, d: w.path.length }; } return best; }).filter(x => !!x).sort((x, y) => x!.d - y!.d)[0]!; assert.ok(near, 'a neighbour to attack by land');
  const give = seated(T, 'ann', near.a), r = S.rel(near.a, near.b); if (!r.war) assert.equal(give('war', near.b), null); st.civs[near.a].treasury = 1e9; const before = power(S, st.civs[near.a]); const no = give('raise', near.home, 40000); assert.equal(no, null, String(no)); const f = st.game!.forces.filter(x => x.civ === near.a).at(-1)!; assert.ok(f.men > 100); assert.ok(f.ready > 0, 'soldiers take time to muster'); assert.ok(power(S, st.civs[near.a]) > before); f.men = 60000; assert.equal(give('march', f.id, near.goal.cell), null); const men0 = f.men; let sieged = false; for (let k = 0; k < 36 * 14 && near.goal.civ !== near.a; k++) { T.runTo(T.tick + 1); const q = st.game!.forces.find(x => x.id === f.id); if (q && q.siege > 0) sieged = true; if (!q) break; }
  assert.ok(sieged, 'a town is not taken by arriving'); assert.equal(near.goal.civ, near.a, 'the town fell'); const left = st.game!.forces.find(x => x.id === f.id); if (left) assert.ok(left.men < men0, 'war costs lives'); sound(T);
});

test('soldiers cross the sea only in ships', () => {
  const T = new Timeline(cfg(34, { isles: 0.9, peoples: 6 })); T.advance(900); const S = T.sim, st = S.st; let way: { civ: number; port: (typeof st.towns)[0]; goal: number } | null = null; for (const c of st.civs) { if (!c.alive || way || c.mul.sail < 1) continue; for (const p of S.townsOf(c.id)) { if (!p.coastal || way) continue; for (const t of st.towns) if (t.alive && t.civ !== c.id && folk(t) > 0 && !S.way(p.cell, t.cell, 0, c) && S.way(p.cell, t.cell, 2, c)) { way = { civ: c.id, port: p, goal: t.cell }; break; } } }
  assert.ok(way, 'an island across the water'); const give = seated(T, 'ann', way!.civ); st.civs[way!.civ].treasury = 1e9; assert.equal(give('raise', way!.port.id, 300), null); const f = st.game!.forces.filter(x => x.civ === way!.civ).at(-1)!; f.ready = 0; f.men = 300; f.ships = 0; assert.ok(give('march', f.id, way!.goal), 'no ships, no crossing'); f.ships = 4; const why = give('march', f.id, way!.goal); assert.equal(why, null, String(why)); let wet = 0; for (let k = 0; k < 120; k++) { T.runTo(T.tick + 1); const q = st.game!.forces.find(x => x.id === f.id); if (!q) break; if (!S.planet.land[q.cell]) wet++; } assert.ok(wet > 0, 'it sailed');
});

test('a silent ruler is covered by a regent, who never starts a war', () => {
  const T = new Timeline(cfg(35, { isles: 0 })); T.advance(500); const c = T.sim.st.civs.filter(q => q.alive).sort((a, b) => b.pop - a.pop)[0], give = seated(T, 'ann', c.id); assert.equal(give('regent', 2), null); const n = T.events.length; T.advance(800); assert.ok(!T.events.slice(n).some(e => e.k === 'war' && new RegExp(`^${c.name} (goes to|declares) war`).test(e.txt)), 'the regent kept the peace'); sound(T); if (T.sim.st.civs[c.id].alive) { assert.equal(T.sim.st.game!.seats[c.id].p, 'ann', 'the throne is still theirs'); assert.equal(give('leave'), null); assert.equal(T.sim.st.game!.seats[c.id].p, ''); }
});

test('a save code brings back a game with its orders, wars and seats', () => {
  const T = new Timeline(cfg(36)); T.advance(400); const c = T.sim.st.civs.filter(q => q.alive).sort((a, b) => b.pop - a.pop)[0], give = seated(T, 'ann', c.id); give('tax', 0.22); T.runTo(T.tick + 50); T.sim.st.civs[c.id].alive && give('raise', T.sim.townsOf(c.id)[0].id, 300); T.runTo(T.tick + 400); const code = encode({ cfg: T.cfg, cmds: T.cmds, year: T.head }), d = decode(code), U = new Timeline(d.cfg, d.cmds); U.runTo(T.tick); assert.equal(U.sim.fingerprint(), T.sim.fingerprint()); assert.equal(U.sim.st.game!.seats[c.id].p, 'ann'); assert.deepEqual(d.cfg.play, { start: 1 });
});
