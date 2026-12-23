import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline, decode, encode } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';
import { BT, CITY_GOODS, GI, TICKS } from '../src/engine/citydata.ts';
import { refuse } from '../src/engine/city.ts';
import { deploy, muster, power, powers } from '../src/engine/game.ts';
import { KINDS, SUPPORT, U, UNITS, against, beats, builds, mix, none, spare, wear, worth } from '../src/engine/units.ts';

const cfg = (o: Partial<WorldConfig> = {}): WorldConfig => ({ ...DEFAULT_CONFIG, seed: 33, size: 16, peoples: 5, arms: true, units: true, play: { start: 1 }, ...o });
/** Two neighbours at war, all known technology, one of them in our hands. */
function war(year = 500) { const T = new Timeline(cfg()); T.advance(year); const S = T.sim, st = S.st, [a, b] = st.civs.filter(c => c.alive).sort((x, y) => y.pop - x.pop); for (const c of [a, b]) { c.tech.fill(1); c.treasury = 1e9; c.weary = 0; } b.gov = a.gov; b.laws = [...a.laws]; b.legit = a.legit; b.ruler.traits = [...a.ruler.traits]; b.mul = { ...a.mul }; let n = 0; const give = (...q: (string | number)[]) => { S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ: a.id, a: q, p: 'me', n: ++n }); return S.replies[0]?.why ?? null; }; give('claim', 0, 0); const r = S.rel(a.id, b.id); r.met = 1; r.ally = 0; r.war = st.year; st.game!.forces.length = 0; return { T, S, st, a, b, give, g: st.game!, seat: st.game!.seats[a.id] }; }

test('every kind has a rival it beats and one it fears', () => {
  const F = -1; for (const [x, y] of [[U.archers, F], [U.cavalry, U.archers], [U.cavalry, U.guns], [F, U.cavalry], [U.guns, F], [U.tanks, F], [U.tanks, U.guns], [U.planes, U.tanks], [U.flak, U.planes], [U.planes, U.warships]]) assert.ok(beats(x, y) > 1.2 && beats(x, y) > beats(y, x), `${UNITS[x]?.name ?? 'Foot'} beat ${UNITS[y]?.name ?? 'foot'}`);
  const f = (k: number, w: number) => ({ men: 1000, u: none().map((_, i) => (i === k ? w / UNITS[k].worth : 0)) }) as never as Parameters<typeof against>[0]; for (const [x, y] of [[U.cavalry, U.archers], [U.planes, U.tanks], [U.flak, U.planes], [U.tanks, U.guns]]) assert.ok(against(f(x, 1000), 1000, f(y, 1000)) > against(f(y, 1000), 1000, f(x, 1000)) * 1.1, `equal worth of ${UNITS[x].key} defeats ${UNITS[y].key}`);
  const plain = { men: 800 } as never as Parameters<typeof against>[0]; assert.equal(against(plain, 800, plain), 800, 'without kinds nothing changes'); assert.ok(UNITS.every(q => q.note && q.many)); assert.equal(UNITS.length, KINDS);
});

test('in the field the right kind decides the battle', () => {
  let won = 0; for (let k = 0; k < 6; k++) { const { T, S, st, a, b, g } = war(300 + k * 40); let cell = -1; for (let i = 0; i < S.planet.n && cell < 0; i++) if (S.planet.land[i] && st.owner[i] < 0) cell = i; const x = muster(S, a.id, cell, 3000, 0, st.towns[a.capital].id), y = muster(S, b.id, cell, 3000, 0, st.towns[b.capital].id); x.u = none(); y.u = none(); x.u[U.planes] = 9; y.u[U.tanks] = 17; const m = powers(S); for (const c of [a, b]) assert.equal(m[c.id], power(S, c)); for (let t = 0; t < 15 && x.grit > 0.5 && y.grit > 0.5; t++) T.runTo(T.tick + 1); if (x.men > y.men) won++; } assert.ok(won >= 5, `planes beat tanks ${won} times of 6`);
});

test('neither army has an edge for being raised first', () => {
  let first = 0, all = 0; for (let k = 0; k < 5; k++) for (const turn of [0, 1]) { const { T, S, st, a, b, g } = war(300 + k * 30); let cell = -1; for (let i = 0; i < S.planet.n && cell < 0; i++) if (S.planet.land[i] && st.owner[i] < 0) cell = i; const [p, q] = turn ? [b, a] : [a, b], x = muster(S, p.id, cell, 4000, 0, st.towns[p.capital].id), y = muster(S, q.id, cell, 4000, 0, st.towns[q.capital].id); for (let t = 0; t < 7; t++) T.runTo(T.tick + 1); all++; first += x.men / (x.men + y.men); void g; } assert.ok(Math.abs(first / all - 0.5) < 0.06, `the first army keeps ${(100 * first / all).toFixed(0)}% of those left`);
});

test('units are handed out, returned, shared and never appear from nowhere', () => {
  const { S, st, a, g, give, seat } = war(); const home = st.towns[a.capital]; seat.park = none(); seat.park[U.tanks] = 40; seat.park[U.planes] = 10; seat.park[U.missiles] = 5; const f = muster(S, a.id, home.cell, 4000, 0, home.id), all = (k: number) => seat.park![k] + g.forces.reduce((n, q) => n + (q.civ === a.id ? q.u?.[k] ?? 0 : 0), 0);
  assert.equal(give('attach', f.id, U.tanks, 15), null); assert.equal(f.u![U.tanks], 15); assert.equal(all(U.tanks), 40); assert.equal(give('attach', f.id, U.tanks, 1e9), null); assert.ok(worth(f.u) <= f.men * SUPPORT + 1e-6, 'an army carries only what it can supply'); assert.ok(spare(f) < 1); assert.match(give('attach', f.id, U.planes, 3)!, /guard and supply/); assert.equal(give('attach', f.id, U.tanks, -99), null); assert.equal(all(U.tanks), 40); assert.match(give('attach', f.id, U.missiles, 1)!, /launched from your towns/); assert.match(give('attach', f.id, U.warships, 1)!, /fleet/);
  assert.ok(deploy(S, a.id) > 0); assert.ok(f.u![U.tanks] > 0 && f.u![U.planes] > 0, 'every kind joins in proportion'); assert.equal(all(U.planes), 10); assert.equal(give('split', f.id, 2000, 0), null); const q = g.forces.at(-1)!; assert.ok(Math.abs(q.u![U.tanks] - f.u![U.tanks]) < 1e-9); assert.ok(Math.abs(all(U.tanks) - 40) < 1e-9); assert.equal(give('disband', q.id), null); assert.ok(Math.abs(all(U.tanks) - 40) < 1e-9); f.cell = S.planet.nbr[home.cell * 6]; assert.match(give('attach', f.id, U.tanks, 1)!, /friendly town/); for (const bad of [['attach', f.id, 99, 1], ['attach', 1e9, 0, 1], ['attach', f.id, 0, NaN], ['strike', f.id, -5], ['strike', 1e9, 3], ['launch', NaN, 3], ['launch', 2, 1e9]]) assert.ok(give(...(bad as (string | number)[])), JSON.stringify(bad));
});

test('air strikes and missiles reach, hurt, and are stopped by air defence', () => {
  const go = (flak: number) => { const { S, st, a, b, g, give, seat } = war(); const home = st.towns[a.capital], f = muster(S, a.id, home.cell, 5000, 0, home.id); f.u = none(); f.u[U.planes] = 12; const near = [0, 1, 2, 3, 4, 5].map(q => S.planet.nbr[home.cell * 6 + q]).find(j => j >= 0 && S.planet.land[j])!, e = muster(S, b.id, near, 5000, 0, st.towns[b.capital].id); e.u = none(); e.u[U.flak] = flak; const why = give('strike', f.id, near); assert.equal(why, null); const lost = 5000 - e.men, down = 12 - f.u[U.planes]; assert.match(give('strike', f.id, near)!, /made ready/); seat.park = none(); seat.park[U.missiles] = 6; const m0 = e.men; assert.equal(give('launch', 6, near), null); assert.equal(seat.park[U.missiles], 0); void g; return { lost, down, rockets: m0 - e.men }; };
  const bare = go(0), kept = go(40); assert.ok(bare.lost > 50 && bare.rockets > 50, JSON.stringify(bare)); assert.ok(kept.lost < bare.lost * 0.8 && kept.rockets < bare.rockets * 0.8, `${JSON.stringify(bare)} ${JSON.stringify(kept)}`); assert.ok(kept.down > bare.down); assert.equal(bare.down, 0);
  const { S, st, a, b, give, seat } = war(), t = S.townsOf(b.id).sort((x, y) => S.dist(x.cell, st.towns[a.capital].cell) - S.dist(y.cell, st.towns[a.capital].cell))[0]; t.walls = 0.8; seat.park = none(); seat.park[U.missiles] = 30; const w = give('launch', 30, t.cell); if (w === null) assert.ok(t.walls < 0.8, 'a town under fire loses its walls'); else assert.match(w, /near enough/); S.rel(a.id, b.id).war = 0; seat.park[U.missiles] = 5; assert.match(give('launch', 5, t.cell)!, /no enemy/);
});

test('factories in a governed town build what they are for', () => {
  const { T, S, a, give, seat } = war(); const t = S.townsOf(a.id).sort((x, y) => y.adults - x.adults)[0]; T.command({ t: 'city', y: 0, k: 0, town: t.id, a: ['charter', 1], p: 'me', n: 900 }); const c = S.cityOf(t.id)!; void give; for (const T2 of BT.filter(q => q.unit !== undefined)) { assert.equal(typeof T2.arms, 'number'); for (const g of Object.keys(T2.use)) assert.ok(CITY_GOODS[GI[g]], g); } assert.match(refuse(S, c, BT.findIndex(q => q.key === 'bowyer'), 3, 3)!, /Newer weapons/); seat.park = none(); c.mk = none(); c.mk[U.tanks] = 2 * TICKS; const y = S.st.year; while (S.st.year === y) T.runTo(T.tick + 1); assert.ok(c.built![U.tanks] > 0 && seat.park[U.tanks] >= c.built![U.tanks] * 0.9, `${c.built![U.tanks]} tanks built, ${seat.park[U.tanks]} in reserve`); assert.equal(c.mk![U.tanks], 0);
});

test('realms build what they know, and more of what they need', () => {
  const { a } = war(); const old = { ...a, tech: a.tech.map(() => 0) }; assert.deepEqual(UNITS.map((_, k) => builds(old, k)).flatMap((q, k) => (q ? [UNITS[k].key] : [])), ['archers']); assert.ok(!builds(a, U.cavalry) && builds(a, U.tanks)); const calm = mix(a, true, none()), foe = none(); foe[U.planes] = 50; const wary = mix(a, true, foe); assert.ok(Math.abs(calm.reduce((x, y) => x + y, 0) - 1) < 1e-9); assert.ok(wary[U.flak] > calm[U.flak] * 1.5, 'planes call for air defence'); assert.equal(mix(a, false, none())[U.warships], 0); const u = none(); u[U.archers] = 100; u[U.tanks] = 100; wear(a, u); assert.ok(u[U.archers] < u[U.tanks], 'the outdated go first');
});

test('AI rulers fight with everything they have and the numbers stay sound', () => {
  for (const o of [{ seed: 21, size: 16, peoples: 7, isles: 0.4 }, { seed: 6, size: 24, land: 'earth' as const, nations: true as const, conflict: 1 }]) { const T = new Timeline(cfg(o)), to = 'nations' in o ? 16 : 1300; T.advance(to); const st = T.sim.st, g = st.game!; let kinds = 0; for (const f of g.forces) { for (const n of f.u ?? []) assert.ok(Number.isFinite(n) && n >= 0); assert.ok(worth(f.u) <= f.men * SUPPORT * 1.7 + 400, `${f.name} has ${worth(f.u)} for ${f.men} men`); if (f.u?.some(n => n > 0)) kinds++; } assert.ok(kinds > 0, 'armies take units along'); for (const s of g.seats) for (const n of s.park ?? []) assert.ok(Number.isFinite(n) && n >= 0); for (const c of st.civs) assert.ok(Number.isFinite(c.treasury)); if ('nations' in o) assert.ok(T.events.some(e => e.data?.fx === 'air'), 'planes fly'); const d = decode(encode({ cfg: T.cfg, cmds: [], year: T.head })); assert.equal(d.cfg.units, true); }
});
