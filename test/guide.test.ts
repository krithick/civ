import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';
import type { Planet } from '../src/engine/planet.ts';
import { makeHost } from '../src/ui/worker.ts';
import type { View } from '../src/ui/worker.ts';
import { STEPS, card, current, danger, errand, fresh, friend, progress, study, throne } from '../src/ui/guide.ts';
import type { Ctx } from '../src/ui/guide.ts';

const OLD: WorldConfig = { ...DEFAULT_CONFIG, seed: 2063, peoples: 9, land: 'one', ocean: 0.7, play: { start: 560 }, arms: true, units: true, supply: true }, EARTH: WorldConfig = { ...DEFAULT_CONFIG, seed: 2026, size: 42, land: 'earth', nations: true, conflict: 0.6, play: { start: 1 }, arms: true, units: true, supply: true };
const DAWN: WorldConfig = { ...OLD, founders: 3000, play: { start: 120 }, ages: true };
function world(cfg: WorldConfig, years = 0) {
  const h = makeHost(), ready = h({ m: 'new', cfg, cmds: [] }) as { planet: Planet }; let n = 0; const go = (tick: number, me = -1): View => (h({ m: 'go', year: 0, tick, me, pick: { civ: -1, town: -1 }, ev: 0, rows: 0, ms: 1e9 }) as { view: View }).view, start = (cfg.play!.start + years) * 36;
  const say = (civ: number, ...a: (number | string)[]) => h({ m: 'command', cmds: [{ t: 'rule', y: 0, k: 0, civ, a, p: `p${civ}`, n: ++n }] }); return { planet: ready.planet, go, say, start, first: go(start) };
}
const app = (v: View, W: ReturnType<typeof world>, cfg: WorldConfig, me: number): Ctx => ({ a: { a: { view: v, cfg, world: { rel: { p: W.planet } } }, me, guide: fresh(), net: null, city: null, screen: 'realm', pick: { civ: me, town: -1 }, force: -1 } as never, playing: false });

/** Every suggestion the guide makes is put to the engine, for every country there is. */
for (const [label, cfg, years] of [['the stone age', DAWN, 0], ['ages later', DAWN, 230], ['the ancient world', OLD, 0], ['a century later', OLD, 100], ['today’s Earth', EARTH, 1]] as const) test(`the guide only suggests what the rules allow: ${label}`, () => {
  const W = world(cfg, years), v = W.first, live = v.civs.filter(c => c.alive); let sent = 0, taught = 0; const off: [number, string][] = [], small: string[] = []; const asked = live.filter(c => friend(v, c.id)).length; for (const c of live) W.say(c.id, 'claim', 0, 0); W.go(W.start);
  for (const c of live) { const t = study(v, c), e = errand(v, c.id, W.planet.nbr, W.planet.land); if (t >= 0) { W.say(c.id, 'research', t); taught++; } if (e) { assert.equal(e.f.civ, c.id); W.say(c.id, 'march', e.f.id, e.cell); sent++; off.push([e.f.id, c.name]); const o = v.towns.find(q => q.id === v.owner[e.cell]); assert.ok(!o || o.cell === e.cell || ![0, 1, 2, 3, 4, 5].some(q => W.planet.nbr[e.cell * 6 + q] === o.cell), `${c.name}: a click there would mean the town`); } else { const mine = new Set(v.towns.filter(q => q.civ === c.id).map(q => q.id)); let land = 0; for (const q of v.owner) if (mine.has(q)) land++; small.push(`${c.name} ${land}`); assert.ok(land <= 9, `${c.name} has ${land} tiles and nowhere to march`); } }
  const now = W.go(W.start).game!, no = now.replies; for (const [id, n] of off) assert.ok(now.forces.find(f => f.id === id)!.path.length > 0, `the army of ${n} really marches`); assert.deepEqual(no.map(r => `${v.civs[+r.p.slice(1)].name}: ${r.why}`), [], 'nothing is refused'); assert.ok(sent >= live.length * 0.65, `${sent} of ${live.length} armies have somewhere to go, not ${small.join(', ')}`); assert.ok(taught >= live.length * 0.9, `${taught} of ${live.length} can study something`); if (cfg === EARTH) assert.ok(asked >= live.length * 0.95, `${asked} of ${live.length} have someone to befriend`);
});

test('the friend the guide names signs the pact', () => {
  const W = world(EARTH, 1), v = W.first, some = v.civs.filter(c => c.alive).filter((_, i) => i % 6 === 0); let yes = 0, all = 0; const wish = new Map<number, number>(), led = new Set(some.map(c => c.id)); for (const c of some) W.say(c.id, 'claim', 0, 0); const w = W.go(W.start); for (const c of some) { const o = friend(w, c.id); if (o) { assert.ok(!led.has(o.id), 'an AI, who answers at once'); wish.set(c.id, o.id); W.say(c.id, 'offer', o.id, 'trade', 0); } }
  const x = W.go(W.start + 8); for (const [a, b] of wish) { all++; if (x.rels.some(r => r.trade && ((r.a === a && r.b === b) || (r.b === a && r.a === b)))) yes++; } assert.ok(all > 20 && yes === all, `${yes} of ${all} signed`);
});

test('the first throne it offers is a kind one', () => {
  for (const cfg of [OLD, { ...OLD, seed: 77 }, EARTH]) { const v = world(cfg).first, c = throne(v)!, live = v.civs.filter(q => q.alive); assert.ok(c.alive && c.towns >= 3, c.name); assert.ok(!v.rels.some(r => r.war && (r.a === c.id || r.b === c.id)), 'at peace'); const calm = live.map(q => danger(v, q.id)).sort((a, b) => a - b); assert.ok(danger(v, c.id) <= calm[Math.floor(calm.length / 2)], 'with less to fear than most'); if (live.length > 20) assert.ok(v.game!.might[c.id] < Math.max(...live.map(q => v.game!.might[q.id])), 'and not the strongest of all'); }
});

test('steps wait, stand aside and finish as they should', () => {
  const W = world(OLD), v = W.first, id = throne(v)!.id, c = app(v, W, OLD, -1), g = c.a.guide; assert.equal(current(c).key, 'throne'); W.say(id, 'claim', 0, 0); c.a.me = id; c.a.pick.civ = id; c.a.a.view = W.go(W.start, id); assert.equal(current(c).key, 'play'); g.now = 'play'; c.playing = true; assert.ok(current(c).done(c)); g.past.push('play'); assert.equal(current(c).key, 'tax'); g.now = 'tax';
  // a step stays on the card while others become possible, and orders given early are not asked for again
  g.did.push('research'); assert.equal(current(c).key, 'tax'); g.did.push('tax'); assert.ok(current(c).done(c)); g.past.push('tax'); g.now = ''; assert.equal(current(c).key, 'town'); g.past.push('town', 'homes'); const mine = c.a.a.view!.civs[id]; mine.focus = 5; mine.prog[5] = 15; g.did = ['tax']; assert.equal(current(c).key, 'learning', 'nobody is told to drop what is half done'); mine.focus = -1; g.did.push('research'); assert.equal(current(c).key, 'raise', 'studying was done already, and no one is known who can write'); assert.ok(g.past.includes('study')); g.past.push('raise'); assert.equal(current(c).key, 'march');
  // war pushes everything else aside, once
  const r = v.rels[0] ?? { a: 0, b: 1 }; c.a.a.view!.rels.push({ a: id, b: v.civs.find(q => q.alive && q.id !== id)!.id, view: -50, war: 560, ally: 0, trade: 0, flow: 0, cause: 'land', wars: 1 }); void r; assert.equal(current(c).key, 'attack'); g.past.push('attack'); assert.equal(current(c).key, 'march'); g.past.push('march'); assert.equal(current(c).key, 'end'); assert.ok(progress(c) > 0.8 && progress(c) <= 1);
  // a letter asks for an answer, and any answer will do
  c.a.a.view!.game!.offers.push({ id: 1, from: r.a === id ? r.b : r.a, to: id, kind: 'peace', n: 0, y: 560, k: 0, about: -1 }); g.past = g.past.filter(k => k !== 'mail'); g.now = ''; g.did = []; assert.equal(current(c).key, 'mail'); assert.match(card(c, current(c), false), /A letter for you/); g.did.push('answer'); assert.ok(current(c).key !== 'mail'); c.a.a.view!.game!.offers.length = 0;
  // nobody pauses a shared world, so nobody is told to press play
  c.a.net = {} as never; c.a.guide = fresh(); assert.equal(current(c).key, 'tax');
  // names of peoples and towns are text, never markup
  c.a.net = null; v.civs[id].name = '<img src=x>'; c.a.a.view!.civs[id].name = '<img src=x>'; for (const s of STEPS) if (s.key !== 'throne' && (s.fits?.(c) ?? true)) assert.ok(!card(c, s, false).includes('<img'), s.key);
});
