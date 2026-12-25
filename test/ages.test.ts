import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline, decode, encode } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';
import { ERAS, TECHS, TX } from '../src/engine/data.ts';
import { DOWRY, FIRST, LAST, TRUCE, goals, met, price, ready, sheltered } from '../src/engine/ages.ts';
import type { Goal } from '../src/engine/ages.ts';
import { haven } from '../src/engine/game.ts';
import { makeHost } from '../src/ui/worker.ts';
import type { View } from '../src/ui/worker.ts';
import { alarms, opens, quest } from '../src/ui/ages.ts';
import { friend, study, throne } from '../src/ui/guide.ts';

const DAWN = 120, cfg = (o: Partial<WorldConfig> = {}): WorldConfig => ({ ...DEFAULT_CONFIG, seed: 77, size: 24, land: 'one', ocean: 0.68, peoples: 7, founders: 3000, play: { start: DAWN }, arms: true, units: true, supply: true, ages: true, ...o });
function realm(year = DAWN, o: Partial<WorldConfig> = {}) { const T = new Timeline(cfg(o)); T.advance(year); const S = T.sim, st = S.st, c = st.civs.filter(q => q.alive).sort((a, b) => b.pop - a.pop)[0]; let n = 0; const give = (...a: (string | number)[]) => { S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ: c.id, a, p: 'me', n: ++n }); return S.replies[0]?.why ?? null; }; assert.equal(give('claim', 0, 0), null); return { T, S, st, c, give }; }

test('all peoples start alike, and no one knows what belongs to an age they have not entered', () => {
  const T = new Timeline(cfg()), S = T.sim; for (const c of S.st.civs) { assert.equal(c.era, 1); assert.deepEqual(TECHS.filter(t => c.tech[t.id]).map(t => t.key).sort(), [...FIRST].sort()); } const top: number[] = [];
  for (let y = 20; y <= 620; y += 20) { T.advance(y); if (y === DAWN) for (const c of S.st.civs) if (c.alive) assert.ok(c.treasury > 0.5 * c.gdp * DOWRY, `${c.name} has a chest to begin with`); for (const c of S.st.civs) if (c.alive) for (const t of TECHS) if (c.tech[t.id]) assert.ok(t.era <= c.era, `${c.name} of the ${ERAS[c.era]} age knows ${t.name}`); top.push(Math.max(...S.st.civs.filter(c => c.alive).map(c => c.era))); }
  assert.ok(top[top.length - 1] >= 4, `AI rulers climb by themselves: ${top}`); assert.ok(top.every((e, i) => !i || e - top[i - 1] <= 1), 'one age at a time'); for (const s of S.st.game!.seats) { const y = (s.aged ?? []).filter(x => x); assert.ok(y.every((v, i) => !i || v >= y[i - 1])); }
});

test('an age is entered when its goals are met, at a fixed price, and never skipped', () => {
  const { S, st, c, give } = realm(); assert.ok(!ready(S, c)); assert.match(give('advance')!, /not ready/); assert.match(give('research', TX.bronze)!, /belongs to the Bronze age/); for (const t of TECHS) if (t.era === 1) c.tech[t.id] = 1; c.pop = 4e4; c.towns = 3; c.treasury = price(c) - 1; assert.match(give('advance')!, /not ready/); c.treasury = price(c) + 500; const legit = c.legit;
  assert.ok(ready(S, c)); assert.equal(give('advance'), null); assert.equal(c.era, 2); assert.ok(Math.abs(c.treasury - 500) < 1e-6, 'paid once'); assert.ok(c.legit >= legit); assert.equal(st.game!.seats[c.id].aged![2], st.year); assert.match(give('advance')!, /not ready/); assert.match(give('research', TX.iron)!, /belongs to the Classical age/); assert.equal(give('research', TX.wheel), null);
  c.towns = 1; const g = goals(S, c).find(q => q.key === 'towns')!; assert.ok(!met(g, c.pop)); assert.ok(met(g, g.or!), 'one great people will do as well as many towns'); c.era = LAST; assert.deepEqual(goals(S, c), []); assert.match(give('advance')!, /no later age/);
  const old = new Timeline(cfg({ ages: undefined })); old.advance(DAWN); const q = old.sim.st.civs.find(x => x.alive)!; old.command({ t: 'rule', y: 0, k: 0, civ: q.id, a: ['claim', 0, 0], p: 'me', n: 1 }); old.sim.replies.length = 0; old.command({ t: 'rule', y: 0, k: 0, civ: q.id, a: ['advance'], p: 'me', n: 2 }); assert.match(old.sim.replies[0].why, /come by themselves/);
});

test('no one makes war on a stone age people while the early peace lasts', () => {
  const { T, S, st, c, give } = realm(); const o = st.civs.find(q => q.alive && q !== c)!, r = S.rel(c.id, o.id); r.met = 1; assert.ok(sheltered(S, c)); assert.match(give('war', o.id)!, /Stone age peoples do not wage war/); c.era = 2; assert.match(give('war', o.id)!, /still in the stone age/); o.era = 2; assert.equal(give('war', o.id), null); assert.ok(r.war);
  for (let y = DAWN; y < DAWN + TRUCE; y += 10) { T.advance(y); for (const k in st.rels) { const q = st.rels[k]; if (q.war && q !== r && st.civs[q.a].alive && st.civs[q.b].alive) assert.ok(st.civs[q.a].era > 1 && st.civs[q.b].era > 1, `year ${y}`); } } T.advance(DAWN + TRUCE); assert.ok(st.civs.every(q => !sheltered(S, q)));
});

test('the land suggested for a new town can be settled at the price that was named', () => {
  let n = 0; for (const seed of [77, 5, 9]) { const T = new Timeline(cfg({ seed })); T.advance(DAWN); const S = T.sim; for (const c of S.st.civs.filter(q => q.alive)) { const h = haven(S, c); if (!h) continue; c.treasury = h.bill; const was = c.treasury, towns = S.townsOf(c.id).length; T.command({ t: 'rule', y: 0, k: 0, civ: c.id, a: ['claim', 0, 0], p: `p${c.id}`, n: 1 }); S.replies.length = 0; T.command({ t: 'rule', y: 0, k: 0, civ: c.id, a: ['colony', h.cell], p: `p${c.id}`, n: 2 }); assert.deepEqual(S.replies, []); assert.equal(S.townsOf(c.id).length, towns + 1); assert.ok(was - c.treasury <= h.bill && was - c.treasury > h.bill - 1); n++; } } assert.ok(n > 12, `${n} suggestions`);
});

test('worlds with ages replay exactly and travel as a code, and today’s countries keep theirs', () => {
  const { T } = realm(200); T.command({ t: 'rule', y: 0, k: 0, civ: 0, a: ['tax', 0.2], p: 'x', n: 9 }); T.advance(320); const d = decode(encode({ cfg: T.cfg, cmds: T.cmds, year: 320 })); assert.equal(d.cfg.ages, true); const V = new Timeline(d.cfg, d.cmds); V.advance(320); assert.equal(V.sim.fingerprint(), T.sim.fingerprint());
  assert.equal(decode(encode({ cfg: { ...cfg(), land: 'earth', nations: true }, cmds: [], year: 1 })).cfg.ages, undefined);
});

test('the clock is stopped once for each new thing, and for nothing else', () => {
  const h = makeHost(); h({ m: 'new', cfg: cfg(), cmds: [] }); const go = (tick: number, me: number) => (h({ m: 'go', year: 0, tick, me, pick: { civ: me, town: -1 }, ev: 0, rows: 0, ms: 1e9 }) as { view: View }).view, v = go(DAWN * 36, 0), g = v.game!, o = v.civs.find(q => q.alive && q.id !== 0)!, t = v.towns.find(q => q.civ === 0)!; g.offers.length = 0; g.forces.length = 0; v.rels.length = 0; const keys = () => [...alarms(v, 0, DAWN).keys()]; assert.deepEqual(keys(), []);
  g.offers.push({ id: 5, from: o.id, to: 0, kind: 'trade', n: 0, y: v.year, k: 0, about: -1 }); assert.deepEqual(keys(), [], 'a trade offer can wait'); g.offers.push({ id: 6, from: o.id, to: 0, kind: 'tribute', n: 0.05, y: v.year, k: 0, about: -1 }); assert.deepEqual(keys(), ['letter:6']); v.rels.push({ a: 0, b: o.id, view: -40, war: v.year, ally: 0, trade: 0, flow: 0, cause: 'land', wars: 1 }); assert.ok(keys().includes(`war:${o.id}:${v.year}`));
  g.forces.push({ id: 1, civ: o.id, men: 900, ships: 0, cell: t.cell, path: [], prog: 0, goal: t.id, ready: 0, home: 0, name: 'First Army', grit: 1, siege: 0.1, full: 900 }); assert.ok(keys().includes(`siege:${t.id}:${o.id}`)); v.year = DAWN + TRUCE - 10; assert.ok(keys().includes('truce')); v.year = DAWN + TRUCE; assert.ok(!keys().includes('truce')); g.me!.goals = [{ key: 'coin', have: 5, want: 5 }] as Goal[]; g.me!.ready = true; assert.ok(keys().includes('age:1')); const app = { me: 0 } as never; assert.deepEqual(quest(app, v)!.go, true); g.me!.goals = []; assert.equal(quest(app, v), null);
  for (let e = 2; e <= LAST; e++) { const x = opens(e); assert.ok(x.learn.length >= 6 && x.build.length + x.units.length + x.rule.length > 0, `${ERAS[e]} opens something`); }
});

/** The balance of the game rests on this: doing what the goals say must be enough. */
test('a player who only follows the goals on screen climbs from stone to the middle ages', () => {
  const world: WorldConfig = { ...DEFAULT_CONFIG, land: 'one', seed: 122, peoples: 9, founders: 3000, ocean: 0.7, play: { start: DAWN }, arms: true, units: true, supply: true, ages: true }, h = makeHost(); h({ m: 'new', cfg: world, cmds: [] }); let me = -1, n = 0, y = DAWN; const go = (): View => (h({ m: 'go', year: 0, tick: y * 36 + 1, me, pick: { civ: me, town: -1 }, ev: 0, rows: 0, ms: 1e9 }) as { view: View }).view, say = (...a: (string | number)[]) => h({ m: 'command', cmds: [{ t: 'rule', y: 0, k: 0, civ: me, a, p: 'you', n: ++n }] });
  let v = go(); me = throne(v)!.id; say('claim', 0, 0); const at: number[] = []; for (; y < 470; y++) { v = go(); const c = v.civs[me], g = v.game!, G = g.me?.goals; assert.ok(c.alive && G, `still ruling in ${y}`); at[c.era] ??= y; if (c.era >= 4) break; for (const o of g.offers.filter(o => o.to === me)) say('answer', o.id, o.kind === 'tribute' || o.kind === 'call' ? 0 : 1); if (G.every(q => met(q, c.pop))) { say('advance'); continue; } const need = (k: string) => G.some(q => q.key === k && !met(q, c.pop));
    if (c.focus < 0) { const t = study(v, c); if (t >= 0) say('research', t); } if (need('towns') && g.me!.haven && g.me!.haven.bill < c.treasury) say('colony', g.me!.haven.cell); if (y % 6 === 0) { const f = friend(v, me); if (f) say('offer', f.id, 'trade', 0); if (need('school') && c.tech[TX.writing]) { if (!c.laws[3]) say('law', 3, 1); say('budget', 1, 0.3); } } if (need('coin') && !need('school') && y % 10 === 0 && c.budget[0] < 0.4) { say('budget', 0, 0.42); say('tax', Math.min(0.24, c.tax + 0.03)); } if (y % 30 === 0) { const [t, l] = Object.entries(g.me!.levy).sort((a, b) => b[1] - a[1])[0], can = Math.min(l, (c.treasury * 0.3 / g.me!.per1000) * 1000); if (can > 100) say('raise', +t, Math.floor(can)); } }
  assert.ok(at[4] < 470, `entered: ${at.map((q, e) => `${ERAS[e]} ${q}`).filter(Boolean).join(', ')}`); assert.ok(at[2] - DAWN >= 25, 'and the first age is not over at once');
});
