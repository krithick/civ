import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import { BT, CITY_GOODS, GI, N, ST } from '../src/engine/citydata.ts';
import { refuse } from '../src/engine/city.ts';
import { armed, muster, power, powers } from '../src/engine/game.ts';

const id = (k: string) => BT.findIndex(b => b.key === k), KINDS = ['armourer', 'foundry', 'armsworks'];
function world(arms: boolean) { const T = new Timeline({ ...DEFAULT_CONFIG, seed: 33, size: 16, peoples: 5, play: { start: 1 }, ...(arms ? { arms: true as const } : {}) }); T.advance(700); const S = T.sim, c = S.st.civs.filter(q => q.alive).sort((a, b) => b.pop - a.pop)[0], t = S.townsOf(c.id).sort((a, b) => b.adults - a.adults)[0]; let n = 0; const rule = (...a: (string | number)[]) => { S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ: c.id, a, p: 'me', n: ++n }); return S.replies[0]?.why ?? null; }, city = (...a: (string | number)[]) => { S.replies.length = 0; T.command({ t: 'city', y: 0, k: 0, town: t.id, a, p: 'me', n: ++n }); return S.replies[0]?.why ?? null; }; rule('claim', 0, 0); c.tech.fill(1, 0, 24); c.treasury = 1e9; city('charter', 1); return { T, S, c, t, rule, city, seat: S.st.game!.seats[c.id], own: S.cityOf(t.id)! }; }

test('a weaponsmith fills the armoury, and new soldiers take their weapons from it', () => {
  const { T, S, t, rule, city, seat, own } = world(true); for (const k of ['ore', 'coal', 'planks', 'stone', 'tools']) own.stock[GI[k]] = 80; own.coin = 1e5; let at = -1; for (let i = 0; i < N * N && at < 0; i++) { const x = i % N, y = Math.floor(i / N); if (!refuse(S, own, id('armourer'), x, y) && [[-1, 0], [2, 0], [0, -1], [0, 2]].some(([q, r]) => own.road[(y + r) * N + x + q])) at = i; } assert.ok(at >= 0, 'room for a smithy'); city('b', id('armourer'), at % N, Math.floor(at / N)); const b = own.b.find(q => q.t === id('armourer'))!; assert.ok(b, 'it was built');
  seat.arms = 0; const y = S.st.year; while (S.st.year < y + 4) { for (const k of ['ore', 'coal', 'planks']) own.stock[GI[k]] = Math.max(own.stock[GI[k]], 40); T.runTo(T.tick + 1); } assert.ok(b.s === ST.OK || b.s === ST.HANDS, `status ${b.s}`); assert.ok(own.forged! > 0, `${own.forged} soldiers armed last year`); assert.ok(seat.arms! > own.forged! * 0.5);
  const before = seat.arms = 400; assert.equal(rule('raise', t.id, 300), null); const f = S.st.game!.forces.filter(q => q.civ === t.civ).at(-1)!; assert.ok(f.kit! >= 300 && armed(f) === 1, 'all armed'); assert.ok(Math.abs(seat.arms! + f.kit! - before) < 1 + (f.kit! - 300)); const kit = f.kit!, left = seat.arms!; assert.equal(rule('split', f.id, 120, 0), null); const g = S.st.game!.forces.at(-1)!; assert.ok(Math.abs(f.kit! + g.kit! - kit) < 1e-6, 'splitting shares the weapons'); assert.equal(rule('disband', g.id), null); assert.ok(Math.abs(seat.arms! - left - g.kit!) < 1e-6, 'disbanding returns them');
});

test('of two equal armies the armed one wins', () => {
  let wins = 0; for (const seed of [1, 2, 3, 4, 5, 6]) { const T = new Timeline({ ...DEFAULT_CONFIG, seed: 40 + seed, size: 16, peoples: 4, arms: true, play: { start: 1 } }); T.advance(300); const S = T.sim, st = S.st, [a, b] = st.civs.filter(c => c.alive), g = st.game!; g.forces.length = 0; const r = S.rel(a.id, b.id); r.met = 1; r.ally = 0; r.war = st.year; for (const k of ['mil'] as const) b.mul[k] = a.mul[k]; b.gov = a.gov; b.laws = [...a.laws]; b.legit = a.legit; b.weary = a.weary = 0; b.ruler.traits = [...a.ruler.traits]; let cell = -1; for (let i = 0; i < S.planet.n && cell < 0; i++) if (S.planet.land[i] && st.owner[i] < 0) cell = i; const x = muster(S, a.id, cell, 5000, 0, st.towns[a.capital].id), y = muster(S, b.id, cell, 5000, 0, st.towns[b.capital].id); x.kit = 5000; assert.ok(power(S, a) > power(S, b) * 0.9); const m = powers(S); for (const c of [a, b]) assert.equal(m[c.id], power(S, c), 'both ways of counting agree'); for (let k = 0; k < 12 && x.grit > 0.5 && y.grit > 0.5; k++) T.runTo(T.tick + 1); if (x.men > y.men) wins++; } assert.ok(wins >= 5, `${wins} of 6`);
});

test('worlds without weapons stay as they were', () => {
  const { S, own, seat, rule, t } = world(false); for (const k of KINDS) { assert.ok(id(k) >= 0); assert.match(refuse(S, own, id(k), 5, 5)!, /New worlds/); } assert.equal(seat.arms, undefined); rule('raise', t.id, 200); assert.ok(S.st.game!.forces.every(f => f.kit === undefined)); const first = BT.findIndex(b => b.arms); assert.ok(BT.slice(first).every(b => b.arms), 'the new buildings are at the end of the list'); for (const k of KINDS) for (const g of Object.keys(BT[id(k)].use)) assert.ok(CITY_GOODS[GI[g]], g);
});
