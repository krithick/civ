import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline, decode, encode } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';
import { buildPlanet } from '../src/engine/planet.ts';
import { CITIES, NATIONS, near } from '../src/engine/earth.ts';
import { atan, sin } from '../src/engine/dmath.ts';
import { menCost, shipCap } from '../src/engine/game.ts';

const earth: WorldConfig = { ...DEFAULT_CONFIG, name: 'Earth', seed: 9, size: 42, land: 'earth', nations: true, arms: true, conflict: 0.6, play: { start: 1 } };
const joined = (p: ReturnType<typeof buildPlanet>, a: [number, number], b: [number, number], land: number) => { const at = (q: [number, number]) => near(p.pos, p.n, q[0], q[1], sin, i => p.land[i] === land), s = at(a), e = at(b), Q = [s], seen = new Set([s]); for (let k = 0; k < Q.length; k++) for (let q = 0; q < 6; q++) { const j = p.nbr[Q[k] * 6 + q]; if (j >= 0 && p.land[j] === land && !seen.has(j)) { seen.add(j); Q.push(j); } } return seen.has(e); };

test('the arc tangent agrees with the platform', () => { for (const x of [-50, -3, -1, -0.2, 0, 1e-6, 0.3, 0.99, 1, 1.01, 7, 1e5]) assert.ok(Math.abs(atan(x) - Math.atan(x)) < 1e-12, `atan(${x})`); });

test('Earth has its own seas, straits and lands at every size', () => {
  for (const size of [24, 32, 42, 48]) { const p = buildPlanet({ ...DEFAULT_CONFIG, size, land: 'earth' }), O: [number, number] = [30, -40], share = p.land.reduce((a, b) => a + b, 0) / p.n; assert.ok(share > 0.27 && share < 0.33, `size ${size}: ${share.toFixed(2)} land`);
    for (const [name, q] of Object.entries({ Mediterranean: [36, 18], Baltic: [58.8, 20], 'North Sea': [55, 4], 'Red Sea': [20, 38.5], 'Persian Gulf': [27, 51.5], 'Sea of Japan': [40, 134], 'South China Sea': [14, 114], Pacific: [0, -150] })) assert.ok(joined(p, O, q as [number, number], 0), `size ${size}: ${name} is cut off`);
    assert.ok(joined(p, [40, -100], [-10, -60], 1), 'the Americas meet'); assert.ok(joined(p, [50, 10], [0, 20], 1), 'Africa meets Asia'); for (const [a, b] of [[[52.8, -1.4], [47, 2.4]], ...(size > 24 ? [[[53.2, -7.8], [52.8, -1.4]]] : []), [[-25, 135], [22, 80]], [[40, -100], [50, 10]]] as [[number, number], [number, number]][]) assert.ok(!joined(p, a, b, 1), `size ${size}: ${a} touches ${b}`); }
});

test('today’s countries stand inside their borders with their own cities', () => {
  const T = new Timeline(earth), S = T.sim, st = S.st, p = S.planet, by = (n: string) => st.civs.find(c => c.name === n)!; assert.ok(st.civs.length > 150, `${st.civs.length} countries`); assert.equal(new Set(st.civs.map(c => c.name)).size, st.civs.length, 'each once');
  for (const [country, city, lat, lon] of [['France', 'Paris', 48.9, 2.3], ['India', 'New Delhi', 28.6, 77.2], ['Brazil', 'Brasília', -15.8, -47.9], ['Egypt', 'Cairo', 30, 31.2], ['Japan', 'Tokyo', 35.7, 139.8], ['United Kingdom', 'London', 51.5, -0.1], ['Australia', 'Canberra', -35.3, 149.1], ['Kenya', 'Nairobi', -1.3, 36.8]] as [string, string, number, number][]) { const c = by(country), cap = st.towns[c.capital]; assert.equal(cap.name, city); const at = near(p.pos, p.n, lat, lon, sin); assert.ok(S.dist(cap.cell, at) < S.cell * 1.5, `${city} is where it should be`); assert.equal(st.towns[st.owner[cap.cell]].civ, c.id); }
  const top = [...st.civs].sort((a, b) => b.pop - a.pop).slice(0, 5).map(c => c.name); for (const n of ['China', 'India', 'United States']) assert.ok(top.includes(n), `${n} is among ${top}`); const all = st.civs.reduce((a, c) => a + c.pop, 0); assert.ok(all > 5e9 && all < 9e9, `${(all / 1e9).toFixed(1)} billion`); for (const c of st.civs) { assert.ok(c.adj && c.gdp > 0 && c.pop > 0, c.name); assert.ok(c.hue >= 0 && c.hue < 24); }
  assert.ok(shipCap(by('France')) > 40000 && menCost(by('France'), 1e5) < by('France').treasury, 'an army can be paid for and can cross the sea');
  assert.ok(S.peek(by('France').id, by('Germany').id)?.met, 'neighbours know each other'); assert.ok(NATIONS.length >= 160 && CITIES.length > 1000);
});

test('today’s Earth holds together, replays exactly and fits in a code', () => {
  const T = new Timeline(earth), S = T.sim, n0 = S.st.civs.length; let war = 0; T.command({ t: 'rule', y: 0, k: 0, civ: 5, a: ['claim', 0, 0], p: 'ann', n: 1 }); T.advance(3); assert.equal(Object.values(S.st.rels).filter(r => r.war && r.war < 2).length, 0, 'no war in the first year'); T.advance(12); for (const r of Object.values(S.st.rels)) if (r.war) war++; const alive = S.st.civs.filter(c => c.alive).length; assert.ok(alive > n0 * 0.85, `${alive} of ${n0} left after twelve years`); for (const c of S.st.civs) assert.ok(Number.isFinite(c.treasury) && Number.isFinite(c.pop)); for (const t of S.st.towns) if (t.alive) assert.ok(t.fed > 0.5, `${t.name} starves`); void war;
  const code = encode({ cfg: T.cfg, cmds: T.cmds, year: T.head }), d = decode(code); assert.deepEqual([d.cfg.land, d.cfg.nations, d.cfg.arms], ['earth', true, true]); const U = new Timeline(d.cfg, d.cmds); U.advance(12); assert.equal(U.sim.fingerprint(), S.fingerprint());
});

test('the first civilizations rise where they really did', () => {
  const T = new Timeline({ ...DEFAULT_CONFIG, seed: 4, size: 32, land: 'earth', peoples: 12, arms: true, play: { start: 1 } }), S = T.sim, st = S.st, p = S.planet; assert.equal(st.civs.length, 12); const egypt = st.civs.find(c => c.name === 'Egypt')!, home = st.towns[egypt.capital]; assert.ok(S.dist(home.cell, near(p.pos, p.n, 29.8, 31.2, sin)) < S.cell * 2.2); assert.ok(home.river, 'on the Nile'); assert.equal(egypt.adj, 'Egyptians'); T.advance(400); assert.ok(st.civs.filter(c => c.alive).length >= 8); assert.ok(st.towns.filter(t => t.alive && CITIES.some(c => c[0] === t.name)).length > 10, 'new towns take real names');
});
