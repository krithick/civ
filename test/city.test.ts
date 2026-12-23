import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/engine/sim.ts';
import { Timeline, decode, encode } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { Command } from '../src/engine/state.ts';
import { BI, BT, CITY_GOODS, GI, GOALS, MAKER, N, SERVICES, STATUS, TICKS, TIERS } from '../src/engine/citydata.ts';
import { at, ground, layout, refuse, stores } from '../src/engine/city.ts';
import type { City } from '../src/engine/city.ts';
import { popOf } from '../src/engine/economy.ts';

const cfg = { ...DEFAULT_CONFIG, size: 20, seed: 7 }, big = (S: Sim) => [...S.live()].sort((a, b) => popOf(b) - popOf(a))[0];
const give = (T: Timeline, town: number, a: (number | string)[]) => T.command({ t: 'city', y: 0, k: 0, town, a });
const started = (year: number, plan = 1, auto = 1) => { const T = new Timeline(cfg); T.advance(year); const t = big(T.sim); give(T, t.id, ['charter', plan]); if (auto) give(T, t.id, ['auto', 1]); return { T, t, c: () => T.sim.cityOf(t.id)! }; };

test('worlds without a governed town replay exactly as they did before cities existed', () => {
  const s = new Sim({ ...DEFAULT_CONFIG, seed: 1931, size: 24 }); for (let i = 0; i < 2600; i++) { s.step(); s.out.length = 0; } assert.equal(s.fingerprint(), '3a2d87f3a7e07255'); assert.equal('gov' in s.st, false);
});

function audit(S: Sim, c: City) {
  const L = layout(S, c), G = ground(S.planet, S.cfg.seed, S.st.towns[c.town].cell), seen = new Set<number>(); assert.equal(c.b.filter(b => b.t === BI.hall).length, 1);
  for (const b of c.b) { const s = BT[b.t].size; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const i = at(b.x + x, b.y + y); assert.ok(!seen.has(i), 'no two buildings overlap'); seen.add(i); assert.equal(c.road[i], 0, 'no road under a building'); assert.notEqual(G.kind[i], 1, `${BT[b.t].name} stands on water`); } for (const v of [b.e, b.p, b.m]) assert.ok(Number.isFinite(v) && v >= 0, BT[b.t].name); if (b.t === BI.house) assert.ok(b.p <= TIERS[b.k].homes + 1e-6); assert.ok(STATUS[b.s]); }
  for (let i = 0; i < N * N; i++) if (c.road[i]) assert.equal(G.kind[i], 0, 'roads run on dry, level land');
  for (const v of c.stock) assert.ok(Number.isFinite(v) && v >= -1e-6, `stock ${c.stock}`); assert.ok(Number.isFinite(c.coin) && c.coin >= -1500); assert.ok(stores(S, c) > 0); void L;
}

for (const [year, plan] of [[260, 0], [1100, 1], [2700, 1]]) test(`a steward keeps a city sound for 60 years from year ${year}`, () => {
  const { T, c } = started(year, plan); for (let y = 0; y < 60; y++) { T.ticks(TICKS); if (!c()) return; if (y % 10 === 0) audit(T.sim, c()); } const p = c().pop.reduce((a, b) => a + b, 0); assert.ok(p > 150, `only ${p.toFixed(0)} people`); assert.ok(c().coin > -1500, 'not bankrupt');
});

test('a city is reproducible, rewindable and forkable', () => {
  const run = () => { const { T, t } = started(400); T.ticks(TICKS * 12 + 7); give(T, t.id, ['tax', 1.2]); T.ticks(50); T.advance(470); return T; }, a = run(), b = run(); assert.equal(a.sim.fingerprint(), b.sim.fingerprint());
  const f = a.sim.fingerprint(); assert.ok(a.at(430).st.gov); assert.equal(a.at(395).st.gov, undefined); const g = a.fork(430); g.advance(470); assert.equal(g.sim.fingerprint(), f, 'an unchanged fork stays identical');
  const h = a.fork(430, [{ t: 'city', y: 430, k: 3, town: a.sim.st.gov!.cities[0].town, a: ['tax', 0] }]); h.advance(470); assert.notEqual(h.sim.fingerprint(), f);
});

test('ticking in small steps equals running whole years', () => { const a = started(400).T, b = started(400).T; for (let k = 0; k < TICKS * 6; k += 5) a.ticks(Math.min(5, TICKS * 6 - k)); a.advance(a.head + (a.sim.st.gov!.sub ? 1 : 0)); b.advance(a.head); assert.equal(a.sim.fingerprint(), b.sim.fingerprint()); });

test('a code saved part-way through a year restores the same moment', () => {
  const { T, t } = started(300, 0, 0), G = ground(T.sim.planet, cfg.seed, t.cell); give(T, t.id, ['h', G.cx - 8, G.cy - 4, G.cx - 3, G.cy - 3]); T.ticks(TICKS + 11); give(T, t.id, ['r', G.cx, G.cy - 2, G.cx + 8, G.cy - 2, 1]); give(T, t.id, ['b', BI.well, G.cx - 4, G.cy - 1]);
  const s = decode(encode({ cfg: T.cfg, cmds: T.cmds, year: T.head, mark: T.sim.fingerprint(), sub: T.sim.st.gov!.sub })), R = new Timeline(s.cfg, s.cmds); R.advance(s.year); R.settle(s.sub!); assert.equal(R.sim.fingerprint(), s.mark); T.ticks(90); R.ticks(90); assert.equal(R.sim.fingerprint(), T.sim.fingerprint(), 'and goes on the same way');
});

test('a town saved in the very year it was founded comes back whole', () => {
  for (const n of [0, 1, 20]) { const { T, t } = started(300, 0, 0), G = ground(T.sim.planet, cfg.seed, t.cell); give(T, t.id, ['h', G.cx - 8, G.cy - 4, G.cx - 3, G.cy - 3]); T.ticks(n); give(T, t.id, ['tax', 0.5]); const s = decode(encode({ cfg: T.cfg, cmds: T.cmds, year: T.head, mark: T.sim.fingerprint(), sub: T.sim.st.gov!.sub })), R = new Timeline(s.cfg, s.cmds); R.advance(s.year); R.settle(s.sub!); assert.equal(R.sim.fingerprint(), s.mark, `after ${n} ticks`); }
});

test('orders are checked, charged and undone', () => {
  const { T, t, c } = started(300, 0, 0), S = T.sim, G = ground(S.planet, cfg.seed, t.cell), coin = c().coin, n = c().b.length; let spot: [number, number] | null = null; for (let y = 2; y < N - 3 && !spot; y++) for (let x = 2; x < N - 3; x++) if (!refuse(S, c(), BI.saw, x, y)) { spot = [x, y]; break; }
  give(T, t.id, ['b', BI.saw, ...spot!]); assert.equal(c().b.length, n + 1); assert.equal(c().coin, coin - BT[BI.saw].coin); give(T, t.id, ['b', BI.saw, ...spot!]); assert.equal(c().b.length, n + 1, 'the ground is taken'); give(T, t.id, ['undo']); assert.equal(c().b.length, n); assert.equal(c().coin, coin);
  give(T, t.id, ['b', BI.electronics, ...spot!]); assert.equal(c().b.length, n, 'not discovered yet'); let wet = -1; for (let i = N * 2; i < N * N; i++) if (G.kind[i] === 1 && i % N > 2 && i % N < N - 4) { wet = i; break; } assert.ok(wet > 0, 'every town has water'); assert.match(refuse(S, c(), BI.well, wet % N, Math.floor(wet / N))!, /water/);
  for (const a of [['b', 999, 1, 1], ['b', BI.well, -5, 1e9], ['h', 0, 0, 1e9, NaN], ['r', -9, 0, 400, 400, 7], ['d', 'x', 'y', 'z', 'w'], ['m', 12345, 3, 3], ['trade', 99, 5, 1e9], ['tax', NaN], ['nonsense'], []]) give(T, t.id, a as never); give(T, 9999, ['charter', 1]); T.ticks(TICKS); audit(S, c());
});

test('a well run city lifts its region', () => {
  const { T, t } = started(1100), P = new Timeline(cfg); P.advance(1100); T.advance(1220); P.advance(1220); const a = T.sim.st.towns[t.id], b = P.sim.st.towns[t.id]; if (!a.alive || !b.alive) return; const c = T.sim.cityOf(t.id)!; assert.ok(c.give[1] > 0.02, `craft bonus ${c.give[1]}`); assert.ok(a.infra > b.infra, 'better built');
});

test('governed towns ship goods to each other, and colonies can be founded', () => {
  const T = new Timeline(cfg); T.advance(1100); const ts = [...T.sim.live()].sort((a, b) => popOf(b) - popOf(a)).slice(0, 2); for (const t of ts) { give(T, t.id, ['charter', 1]); give(T, t.id, ['auto', 1]); } T.ticks(TICKS * 4); const cities = T.sim.st.gov!.cities; assert.equal(cities.length, 2); give(T, ts[0].id, ['lane', ts[1].id, GI.stone, 72]); assert.equal(T.sim.st.gov!.lanes.length, 1); T.ticks(TICKS); give(T, ts[0].id, ['lane', ts[1].id, GI.stone, 0]); assert.equal(T.sim.st.gov!.lanes.length, 0);
  const S = T.sim, cell = S.st.owner.findIndex((o, i) => o < 0 && S.planet.land[i] && S.planet.fert[i] > 0.3), n = S.live().length, cmd: Command = { t: 'colony', y: 0, civ: S.st.towns[ts[0].id].civ, cell, name: 'Haven' }; T.command(cmd); T.advance(T.head + 1); assert.ok(S.live().some(x => x.name === 'Haven')); assert.ok(S.live().length >= n - 1);
});

test('city rule tables are consistent', () => {
  for (const b of BT) { for (const k of [...Object.keys(b.use), ...Object.keys(b.make), ...Object.keys(b.mats)]) assert.ok(GI[k] !== undefined, `${b.key} ${k}`); if (b.work) assert.ok(TIERS[b.work[0]]); if (b.service) assert.ok(SERVICES.some(s => s[0] === b.service)); }
  for (const t of TIERS) { for (const k in t.eat) assert.ok(MAKER[GI[k]] >= 0, `someone makes ${k}`); for (const v of t.need) assert.ok(v === 'power' || BT.some(b => b.service === v), v); } CITY_GOODS.forEach((g, i) => assert.ok(MAKER[i] >= 0, g.key)); assert.equal(GOALS.length, 16);
});
