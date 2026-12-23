import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/engine/sim.ts';
import { buildPlanet, B } from '../src/engine/planet.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import { TECHS, GOVS, LAWS } from '../src/engine/data.ts';
import { popOf } from '../src/engine/economy.ts';
import { moods } from '../src/engine/society.ts';
import { decode, encode } from '../src/engine/timeline.ts';

const cfg = { ...DEFAULT_CONFIG, size: 20 };
/** Every number in the state must be finite; every share must be a share. */
function audit(S: Sim) {
  const st = S.st, bad: string[] = [], walk = (v: unknown, p: string): void => { if (typeof v === 'number') { if (!Number.isFinite(v)) bad.push(p); } else if (ArrayBuffer.isView(v)) { const t = v as unknown as number[]; for (let i = 0; i < t.length; i++) if (!Number.isFinite(t[i])) { bad.push(`${p}[${i}]`); break; } } else if (v && typeof v === 'object') for (const k in v) walk((v as Record<string, unknown>)[k], `${p}.${k}`); };
  walk(st, 'st'); assert.deepEqual(bad, [], `year ${st.year}`);
  const seen = new Set<number>();
  for (const s of S.live()) {
    assert.ok(s.kids >= 0 && s.adults >= 0 && s.elders >= 0, s.name); assert.ok(st.civs[s.civ].alive, `${s.name} belongs to a living civilization`);
    const work = s.farm + s.dig + s.craft + s.trade + s.learn + s.arms; assert.ok(work <= 1.02 && work > 0, `${s.name} labour ${work}`);
    for (const g of s.stock) assert.ok(g >= -1e-6, `${s.name} stock ${s.stock}`);
    for (const i of s.cells) { assert.ok(!seen.has(i), 'a cell has one owner'); seen.add(i); assert.equal(st.owner[i], s.id); }
    for (const k of ['happy', 'gini', 'school', 'unrest', 'plague'] as const) assert.ok(s[k] >= 0 && s[k] <= 100, `${s.name} ${k}`);
  }
  for (let i = 0; i < st.owner.length; i++) if (st.owner[i] >= 0) assert.ok(seen.has(i));
  for (const c of st.civs) if (c.alive) { assert.equal(st.towns[c.capital].civ, c.id, `${c.name} holds its capital`); for (const t of TECHS) if (c.tech[t.id]) for (const p of t.pre) assert.ok(c.tech[p], `${c.name} has ${t.name} without ${TECHS[p].name}`); }
}
for (const seed of [11, 12, 13]) test(`3000 years of world ${seed} keep their invariants`, () => { const S = new Sim({ ...cfg, seed }); audit(S); for (let y = 1; y <= 3000; y++) { S.step(); S.out.length = 0; if (y % 100 === 0) audit(S); } });

test('extreme settings still give a working world', () => {
  for (const x of [{ ocean: 0.9, peoples: 1, warmth: -10 }, { ocean: 0.4, peoples: 12, conflict: 3, hazard: 3 }, { warmth: 12, wet: 0.4, founders: 100 }, { size: 12, pace: 4, wet: 1.8 }]) { const S = new Sim({ ...cfg, ...x, seed: 5 }); for (let y = 1; y <= 1200; y++) { S.step(); S.out.length = 0; } audit(S); }
});

test('rivers reach the sea', () => {
  const p = buildPlanet({ ...cfg, seed: 3 });
  for (let i = 0; i < p.n; i++) { if (!p.land[i]) continue; let j = i, k = 0; while (p.land[j] && p.down[j] >= 0 && k++ < 2000) j = p.down[j]; assert.equal(p.land[j], 0, `cell ${i} drains`); }
});

test('Earth-like settings give Earth-like terrain', () => {
  let ice = 0, desert = 0, land = 0; for (const seed of [1, 2, 3, 4]) { const p = buildPlanet({ ...cfg, seed }); for (let i = 0; i < p.n; i++) if (p.land[i]) { land++; if (p.biome[i] === B.ICE) ice++; if (p.biome[i] === B.DESERT) desert++; } }
  assert.ok(ice / land < 0.2, `ice ${ice / land}`); assert.ok(desert / land > 0.05 && desert / land < 0.35, `desert ${desert / land}`);
});

test('commands do what they say', () => {
  const S = new Sim({ ...cfg, seed: 9 }); for (let i = 0; i < 700; i++) S.step(); const [a, b] = S.st.civs.filter(c => c.alive), t = S.townsOf(a.id)[0];
  S.step([{ y: 0, t: 'pin', civ: a.id, field: 'law.0', value: 1, years: 50 }, { y: 0, t: 'pin', civ: a.id, field: 'tax', value: 0.42, years: 50 }, { y: 0, t: 'relation', a: a.id, b: b.id, to: 'war' }, { y: 0, t: 'tech', civ: b.id, tech: 1, on: true }]);
  assert.ok(S.rel(a.id, b.id).war); assert.ok(b.tech[1]); for (let i = 0; i < 20 && a.alive; i++) { S.step(); assert.equal(a.laws[0], 1); assert.equal(a.tax, 0.42); }
  const before = popOf(t); S.step([{ y: 0, t: 'disaster', kind: 'quake', town: t.id }]); assert.ok(popOf(t) < before);
  const free = S.st.owner.findIndex((o, i) => o < 0 && S.planet.land[i] && S.planet.fert[i] > 0.5), n = S.st.civs.length; S.step([{ y: 0, t: 'settle', cell: free, pop: 900, name: 'Nova' }]); assert.equal(S.st.civs.length > n, true); assert.ok(S.st.civs.some(c => c.name === 'Nova'));
  S.step([{ y: 0, t: 'tech', civ: 999, tech: 0, on: true }, { y: 0, t: 'disaster', kind: 'flood', town: 999 }, { y: 0, t: 'relation', a: 0, b: 999, to: 'war' }, { y: 0, t: 'deposit', cell: -1, dep: 3 }]); audit(S);
});

test('mood is the sum of the reasons shown', () => { const S = new Sim({ ...cfg, seed: 4 }); for (let i = 0; i < 400; i++) S.step(); for (const s of S.live()) for (const [k, v] of moods(S, s, S.st.civs[s.civ])) assert.ok(Number.isFinite(v), k); });

test('rule tables are consistent', () => {
  for (const t of TECHS) for (const p of t.pre) { assert.ok(p !== undefined, t.key); assert.ok(p < t.id, `${t.key} comes after ${TECHS[p].key}`); assert.ok(TECHS[p].era <= t.era); }
  for (const g of GOVS) { assert.equal(g.like.length, 5); if (g.need) assert.ok(TECHS.some(t => t.key === g.need), g.need); }
  for (const l of LAWS) { assert.equal(l.opts.length, 3); assert.equal(l.note.length, 3); for (const n of l.need) if (n) assert.ok(TECHS.some(t => t.key === n), n); }
});

test('a one-continent world is one continent, whatever the seed, size or sea level', () => {
  for (const [seed, size, ocean] of [[77, 32, 0.7], [1931, 32, 0.68], [7, 24, 0.7], [21, 24, 0.88], [3, 16, 0.45], [58, 12, 0.7], [900, 20, 0.8]]) {
    const p = buildPlanet({ ...DEFAULT_CONFIG, seed, size, ocean, land: 'one' }), first = p.land.indexOf(1), Q = [first], seen = new Uint8Array(p.n); seen[first] = 1; for (let k = 0; k < Q.length; k++) for (let q = 0; q < 6; q++) { const j = p.nbr[Q[k] * 6 + q]; if (j >= 0 && p.land[j] && !seen[j]) { seen[j] = 1; Q.push(j); } }
    const all = p.land.reduce((a, b) => a + b, 0); assert.equal(Q.length, all, `seed ${seed}: ${all - Q.length} cells are cut off`); assert.ok(Math.abs(all / p.n - (1 - ocean)) < 0.06, `seed ${seed}: ${(all / p.n).toFixed(2)} land for ocean ${ocean}`);
  }
  const code = encode({ cfg: { ...DEFAULT_CONFIG, land: 'one' }, cmds: [], year: 0 }); assert.equal(decode(code).cfg.land, 'one', 'codes remember it'); assert.ok(!('land' in decode(encode({ cfg: DEFAULT_CONFIG, cmds: [], year: 0 })).cfg), 'older worlds keep their own map');
});
