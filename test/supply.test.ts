import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline, decode, encode } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';
import { buildPlanet, D } from '../src/engine/planet.ts';
import { near } from '../src/engine/earth.ts';
import { sin } from '../src/engine/dmath.ts';
import { muster, strike } from '../src/engine/game.ts';
import { NR, R, RES, able, cover, fields, lust, open, supply, yields } from '../src/engine/supply.ts';
import { KINDS, U, against, mix, none } from '../src/engine/units.ts';

const cfg = (o: Partial<WorldConfig> = {}): WorldConfig => ({ ...DEFAULT_CONFIG, seed: 33, size: 18, peoples: 5, arms: true, units: true, supply: true, play: { start: 1 }, ...o });
/** Two modern realms on one planet: the first has all the oil, the second has none. */
function pair() { const T = new Timeline(cfg()); T.advance(600); const S = T.sim, st = S.st, [a, b] = st.civs.filter(c => c.alive).sort((x, y) => y.pop - x.pop); for (const c of st.civs) if (c.alive) { c.tech.fill(1); c.treasury = 1e9; } st.dep.fill(0); const ca = S.townsOf(a.id).flatMap(t => t.cells); for (let r = 0; r < NR; r++) for (let k = 0; k < 3; k++) st.dep[ca[(r * 3 + k) % ca.length]] = RES[r].dep; const g = st.game!, r = S.rel(a.id, b.id); r.met = 1; r.war = 0; r.ally = 0; r.trade = st.year; r.view = 20; r.border = 1; for (const s of g.seats) { s.ore = [0, 0, 0, 0]; s.ban = []; } let n = 0; const give = (...q: (string | number)[]) => { S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ: a.id, a: q, p: 'me', n: ++n }); return S.replies[0]?.why ?? null; }; give('claim', 0, 0); return { T, S, st, a, b, g, r, give, sa: g.seats[a.id], sb: g.seats[b.id] }; }

test('those who have oil sell it to those who have a treaty', () => {
  const { S, a, b, g, r, sa, sb, give } = pair(), money = [a.treasury, b.treasury]; supply(S); assert.ok(sa.books![R.OIL][0] > 0 && sb.books![R.OIL][0] === 0); assert.ok(sb.books![R.OIL][2] > 0, 'bought'); assert.ok(Math.abs(sb.books![R.OIL][2] - g.deals!.filter(d => d[1] === b.id && d[2] === R.OIL).reduce((x, d) => x + d[3], 0)) <= 3, 'the deals add up'); assert.ok(b.treasury < money[1] && a.treasury > money[0], 'and paid for');
  const paid = money[1] - b.treasury; assert.ok(paid <= money[1] * 0.31, 'no one spends the whole treasury'); assert.equal(give('ban', b.id, 1), null); assert.ok(!open(S, a, b, r)); sb.ore = [0, 0, 0, 0]; supply(S); assert.equal(sb.books![R.OIL][2], 0, 'an embargo stops it'); assert.ok(r.view < 20); assert.equal(give('ban', b.id, 0), null); assert.ok(open(S, a, b, r)); r.war = 5; assert.ok(!open(S, a, b, r), 'so does war'); r.war = 0; r.trade = 0; assert.ok(!open(S, a, b, r), 'and the end of the pact'); r.trade = 1; r.border = 0; g.closed = S.townsOf(b.id).filter(t => t.coastal).map(t => t.id); assert.ok(!open(S, a, b, r), 'and a blockade of every harbour');
});

test('without oil machines fight badly, planes stay down and industry slows', () => {
  const { S, st, a, b, r, sb, g } = pair(); r.trade = 0; const home = st.towns[b.capital], f = muster(S, b.id, home.cell, 6000, 0, home.id), e = muster(S, a.id, S.planet.nbr[home.cell * 6], 6000, 0, st.towns[a.capital].id); f.u = none(); f.u[U.tanks] = 30; f.u[U.planes] = 10; supply(S); assert.ok(sb.fuel! < 0.2, `fuel ${sb.fuel}`); assert.ok(b.short! > 0.1); assert.ok(against(f, 6000, e, 0.3) < against(f, 6000, e, 1) * 0.8); r.war = st.year; assert.match(strike(S, b, f, 10, e.cell)!, /no oil/); sb.ore![R.OIL] = 1e6; supply(S); assert.equal(sb.fuel, 1); assert.equal(strike(S, b, f, 10, e.cell), null); void g;
});

test('what a store cannot supply is not built, and hands turn to other work', () => {
  const { a } = pair(), plan = none().map((_, k) => (k === U.archers ? 0 : 10)), dry = able(a, [0, 1e9, 1e9, 0], plan); assert.equal(dry[U.tanks], 0); assert.equal(dry[U.planes], 0); assert.equal(dry[U.guns], 1); assert.equal(able(a, [1e9, 1e9, 1e9, 1e9], plan)[U.tanks], 1); const m = mix(a, true, none(), dry); assert.equal(m[U.tanks], 0); assert.ok(m[U.guns] > mix(a, true, none())[U.guns] * 1.2); assert.ok(Math.abs(m.reduce((x, y) => x + y, 0) - 1) < 1e-9); assert.equal(m.length, KINDS);
});

test('realms covet what they lack from those who have it', () => { const { S, a, b, r } = pair(); r.trade = 0; supply(S); const w = lust(S, b, a); assert.ok(w.v > 0.3, `${w.v}`); assert.equal(w.r, R.OIL); assert.ok(lust(S, a, b).v < 0.05); assert.equal(cover([5, 10, 2, 0]), 0.7); assert.equal(cover(undefined), 1); });

test('the letters of one kind can be answered together', () => { const { S, st, a, g, give } = pair(); g.offers = st.civs.filter(c => c.alive && c.id !== a.id).map((c, i) => { const q = S.rel(a.id, c.id); q.met = 1; q.war = 0; q.trade = 0; return { id: 9000 + i, from: c.id, to: a.id, kind: 'trade' as const, n: 0, y: st.year, k: 0, about: -1 }; }); const n = g.offers.length; assert.ok(n > 1); assert.equal(give('answers', 'trade', 1), null); assert.equal(g.offers.length, 0); assert.equal(Object.values(st.rels).filter(q => (q.a === a.id || q.b === a.id) && q.trade).length, n); assert.match(give('answers', 'trade', 1)!, /No such offer/); });

test('mines and wells of a governed town fill the realm’s store', () => {
  const { T, S, st, a, g, sa } = pair(); void g; const t = S.townsOf(a.id).sort((x, y) => y.adults - x.adults)[0]; st.dep.fill(0); st.dep[t.cells[0]] = D.COAL; st.dep[t.cells[1 % t.cells.length]] = D.IRON; T.command({ t: 'city', y: 0, k: 0, town: t.id, a: ['charter', 1], p: 'me', n: 700 }); const c = S.cityOf(t.id)!; assert.ok(c, 'governed');
  c.dug = [0, 0, 0, 0]; supply(S); const plain = sa.books![R.COAL][0]; assert.ok(plain > 0); c.dug = [0, 0, 1e6, 0]; supply(S); assert.ok(Math.abs(sa.books![R.COAL][0] - plain * 2) <= 2, 'at most double'); assert.deepEqual(c.dug, [0, 0, 0, 0], 'counted once'); c.dug = undefined;
  let most = 0; for (let y = 0; y < 14 && !most; y++) { T.advance(T.head + 1); const q = S.cityOf(t.id); if (!q) break; T.ticks(12); most = Math.max(most, ...(q.dug ?? [0])); if (!most) { const w = yields(S, t.cells[0], R.COAL, 1); most = sa.books![R.COAL][0] > w * 1.01 ? 1 : 0; } } assert.ok(most > 0, 'the steward’s mine really digs for the realm');
});

test('salt and spice lie where they do on Earth, and older maps keep their mistake', () => { const at = (p: ReturnType<typeof buildPlanet>, lat: number, lon: number) => p.dep[near(p.pos, p.n, lat, lon, sin, i => p.dep[i] === D.SALT || p.dep[i] === D.SPICE)]; const now = buildPlanet({ ...DEFAULT_CONFIG, size: 42, land: 'earth', supply: true }), then = buildPlanet({ ...DEFAULT_CONFIG, size: 42, land: 'earth' }); assert.equal(at(now, 7, 80.6), D.SPICE); assert.equal(at(now, 23, -4), D.SALT); assert.equal(at(then, 7, 80.6), D.SALT); });

test('on today’s Earth oil is traded, missed and fought over', () => {
  const T = new Timeline(cfg({ seed: 2026, size: 42, land: 'earth', nations: true, conflict: 0.6 })); T.advance(9); const S = T.sim, st = S.st, g = st.game!, by = (n: string) => st.civs.find(c => c.name === n)!; const F = fields(S).filter(f => f[1] === R.OIL); assert.ok(F.length > 25, `${F.length} oil fields`); assert.ok(F.some(f => f[2] === by('Saudi Arabia').id) || !by('Saudi Arabia').alive); const jp = g.seats[by('Japan').id].books![R.OIL]; assert.equal(jp[0], 0, 'Japan has none'); assert.ok(jp[1] > 0 && jp[2] > 0, 'and buys it'); assert.ok(g.deals!.length > 80, `${g.deals!.length} deals`); const live = st.civs.filter(c => c.alive), miss = live.filter(c => cover(g.seats[c.id].books?.[R.OIL]) < 0.9).length; assert.ok(miss > 5 && miss < live.length * 0.75, `${miss} of ${live.length} lack oil`); for (const c of live) { const s = g.seats[c.id]; for (const x of [...s.ore!, s.fuel!, c.short!, c.treasury]) assert.ok(Number.isFinite(x) && x >= -1e-6, c.name); for (const b of s.books!) for (const x of b) assert.ok(Number.isFinite(x) && x >= 0); }
  const sum = (k: number) => live.reduce((n, c) => n + g.seats[c.id].books![R.OIL][k], 0); assert.ok(Math.abs(sum(2) - sum(3)) < live.length, 'every barrel bought was sold'); const d = decode(encode({ cfg: T.cfg, cmds: [], year: 9 })); assert.equal(d.cfg.supply, true); const V = new Timeline(d.cfg, []); V.advance(9); assert.equal(V.sim.fingerprint(), S.fingerprint());
});
