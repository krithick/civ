import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';
import { TICKS } from '../src/engine/citydata.ts';
import { TECHS } from '../src/engine/data.ts';
import { balance, eta, march, muster, threats } from '../src/engine/game.ts';
import type { Tale } from '../src/engine/game.ts';
import { outlook } from '../src/engine/society.ts';
import { battles, span, tell } from '../src/ui/ages.ts';
import type { Fight } from '../src/ui/ages.ts';
import type { View } from '../src/ui/worker.ts';

const cfg = (o: Partial<WorldConfig> = {}): WorldConfig => ({ ...DEFAULT_CONFIG, seed: 33, size: 20, land: 'one', peoples: 6, arms: true, units: true, supply: true, play: { start: 1 }, ...o });
/** Two neighbours at war, the first of them a person’s, with every other army out of the way. */
function war() { const T = new Timeline(cfg()); T.advance(600); const S = T.sim, st = S.st, g = st.game!; const r = Object.values(st.rels).filter(q => q.met && q.border && st.civs[q.a].alive && st.civs[q.b].alive).sort((x, y) => y.border - x.border)[0], me = st.civs[r.a], foe = st.civs[r.b]; let n = 0; const give = (...a: (string | number)[]) => { S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ: me.id, a, p: 'me', n: ++n }); return S.replies[0]?.why ?? null; }; assert.equal(give('claim', 0, 0), null); r.war = st.year; r.ally = 0; r.trade = 0; g.forces.length = 0; me.treasury = foe.treasury = 1e7; return { T, S, st, g, r, me, foe, give }; }

test('an army on its way to a town is reported with its strength, the guards and when it arrives', () => {
  const { T, S, st, me, foe } = war(); const own = S.townsOf(me.id), theirs = S.townsOf(foe.id); let best: [number, number, number] = [9, 0, 0]; for (const a of own) for (const b of theirs) { const d = S.dist(a.cell, b.cell); if (d < best[0]) best = [d, a.id, b.id]; } const to = st.towns[best[1]], f = muster(S, foe.id, st.towns[best[2]].cell, 9000, 0, best[2], 0); assert.deepEqual(threats(S, me.id), []); assert.equal(march(S, f, to.cell), null);
  const t = threats(S, me.id); assert.equal(t.length, 1); assert.equal(t[0].town, to.id); assert.equal(t[0].civ, foe.id); assert.equal(t[0].men, 9000); assert.ok(t[0].guards >= 30 && t[0].odds > 1); assert.deepEqual(threats(S, foe.id), [], 'nobody is warned of their own army'); const said = t[0].ticks, from = st.year * TICKS + st.gov!.sub; let k = 0; while (f.path.length && k++ < 400) T.runTo(from + k); assert.ok(Math.abs(k - said) <= 2, `said ${said} ticks, took ${k}`); assert.equal(f.cell, to.cell); assert.deepEqual(threats(S, me.id), [], 'a siege is another matter'); assert.equal(eta(S, f), 0); assert.equal(span(36), '12 months'); assert.equal(span(1), '1 month'); assert.equal(span(72), '2 years');
});

test('every battle of a person is told from the first round to the last, and told once', () => {
  const { T, S, st, g, me, foe } = war(); const home = st.towns[me.capital], a = muster(S, me.id, home.cell, 500, 0, home.id, 0), b = muster(S, foe.id, S.planet.nbr[home.cell * 6], 900, 0, foe.capital, 0); void b; S.tales.length = 0; const from = st.year * TICKS + st.gov!.sub, heard: Tale[] = []; for (let k = 1; k <= 30; k++) { T.runTo(from + k); heard.push(...S.tales.splice(0)); }
  assert.ok(heard.length >= 2, `${heard.length} rounds`); for (const q of heard) assert.ok(q.a1 <= q.a0 && q.b1 <= q.b0 && [q.a, q.b].includes(me.id)); assert.ok(heard.some(q => q.broke >= 0), 'someone breaks'); void g;
  const v = { game: { tales: heard }, towns: st.towns.map(t => ({ id: t.id, name: t.name })), owner: st.owner, civs: st.civs } as unknown as View, known = new Map<string, Fight>(), fresh = battles(known, v, me.id); assert.equal(known.size, 1); const f = [...known.values()][0]; assert.equal(f.from, 500); assert.equal(f.theirs, 900); assert.equal(f.left, heard[heard.length - 1].a === me.id ? heard[heard.length - 1].a1 : heard[heard.length - 1].b1); assert.ok(f.end !== 0); assert.ok(fresh.length >= 1 && fresh.length <= 2, 'it begins and it ends'); assert.match(tell(f, v), /500 of yours became \d+, 900 of theirs became \d+/); assert.match(tell(f, v), new RegExp(foe.name));
  assert.deepEqual(battles(known, v, me.id), [], 'the same rounds again are no news'); assert.equal(known.size, 1); void a;
});

test('the yearly balance shown is what the chest really gains', () => {
  let n = 0, near = 0; for (const seed of [33, 34, 35]) { const T = new Timeline(cfg({ seed })); T.advance(700); const S = T.sim, st = S.st; for (const c of st.civs) if (c.alive) { T.command({ t: 'rule', y: 0, k: 0, civ: c.id, a: ['claim', 0, 0], p: `p${c.id}`, n: 1 }); c.treasury = Math.min(c.treasury, c.gdp * 0.2); } const was = st.civs.map(c => c.treasury), said = st.civs.map(c => (c.alive ? balance(S, c) : 0)); T.advance(701); for (const c of st.civs) { if (!c.alive || c.treasury <= 0 || !S.townsOf(c.id).length) continue; const got = c.treasury - was[c.id], off = Math.abs(got - said[c.id]) / Math.max(1, c.revenue); n++; if (off < 0.12) near++; } } assert.ok(n >= 12 && near >= n * 0.85, `${near} of ${n} within an eighth of a year's revenue`);
});

test('the years shown for a discovery come true', () => {
  let n = 0, near = 0; for (const seed of [33, 36]) { const T = new Timeline(cfg({ seed })); T.advance(500); const S = T.sim, st = S.st; for (const c of st.civs.filter(q => q.alive).slice(0, 4)) { const y = outlook(S, c); assert.equal(y.length, TECHS.length); for (const t of TECHS) if (c.tech[t.id]) assert.equal(y[t.id], -1); } const watch = st.civs.filter(c => c.alive && c.focus >= 0).map(c => ({ c, t: c.focus, said: outlook(S, c)[c.focus] })).filter(q => q.said > 3 && q.said < 80); for (let k = 1; k <= 90; k++) { T.advance(500 + k); for (const w of watch) if (w.c.alive && w.c.tech[w.t] && !('came' in w)) Object.assign(w, { came: k }); } for (const w of watch as { said: number; came?: number }[]) if (w.came) { n++; if (w.came <= w.said * 1.25 + 2 && w.came >= w.said * 0.5 - 2) near++; } } assert.ok(n >= 4 && near >= n * 0.75, `${near} of ${n} came when promised`);
});
