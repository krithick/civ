import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Sim } from '../src/engine/sim.ts';
import { Timeline, decode, encode, replicate } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import { cos, exp, log, pow, sin } from '../src/engine/dmath.ts';

const cfg = { ...DEFAULT_CONFIG, size: 20, seed: 7 };

test('deterministic math agrees with the platform to 1e-12', () => {
  for (let i = -300; i <= 300; i++) {
    const x = i / 17, e = exp(x);
    assert.ok(Math.abs(e / Math.exp(x) - 1) < 1e-12, `exp ${x}`); assert.ok(Math.abs(log(e) - x) < 1e-11, `log ${x}`);
    assert.ok(Math.abs(sin(x) - Math.sin(x)) < 1e-11, `sin ${x}`); assert.ok(Math.abs(cos(x) - Math.cos(x)) < 1e-11, `cos ${x}`);
  }
  assert.ok(Math.abs(pow(37.5, 0.62) / 37.5 ** 0.62 - 1) < 1e-12);
});

test('engine never calls approximated Math functions, the clock or Math.random', () => {
  const dir = new URL('../src/engine/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(src, /Math\.(exp|log\w*|pow|sin|cos|tan|a?tanh?2?|sinh|cosh|cbrt|hypot|random)\b/, f);
    assert.doesNotMatch(src, /\bDate\b/, f);
    for (const m of src.matchAll(/\*\*\s*([\w.]+)/g)) assert.equal(m[1], '2', `${f}: ** is only exact enough when squaring`);
  }
});

test('one seed gives one history', () => {
  const run = () => { const s = new Sim(cfg); for (let i = 0; i < 1500; i++) s.step(); return [s.fingerprint(), s.out.length, s.out.at(-1)!.txt]; };
  assert.deepEqual(run(), run());
});

test('different seeds give different histories', () => {
  const at = (seed: number) => { const s = new Sim({ ...cfg, seed }); for (let i = 0; i < 200; i++) s.step(); return s.fingerprint(); };
  assert.notEqual(at(1), at(2));
});

test('rewinding rebuilds the past exactly', () => {
  const straight = new Sim(cfg); for (let i = 0; i < 837; i++) straight.step();
  const t = new Timeline(cfg); t.advance(1400);
  assert.equal(t.at(837).fingerprint(), straight.fingerprint());
  t.at(1200); assert.equal(t.at(837).fingerprint(), straight.fingerprint(), 'after jumping around');
});

test('a fork with no change stays identical; a fork with a change departs only afterwards', () => {
  const a = new Timeline(cfg); a.advance(1300); const f = a.at(1300).fingerprint(), c = a.at(900).st.civs.find(x => x.alive)!;
  const same = a.fork(900); same.advance(1300); assert.equal(same.sim.fingerprint(), f);
  const b = a.fork(900, [{ y: 901, t: 'pin', civ: c.id, field: 'tax', value: 0.5, years: 100 }]); assert.equal(b.sim.fingerprint(), a.at(900).fingerprint()); b.advance(1300);
  assert.notEqual(b.sim.fingerprint(), f);
  assert.deepEqual(b.events.filter(e => e.y <= 900), a.events.filter(e => e.y <= 900));
});

test('undoing a decision removes exactly that decision', () => {
  const a = new Timeline(cfg); a.advance(1500); const war = a.events.find(e => e.k === 'war' && e.data?.attacker !== undefined)!; assert.ok(war, 'a war happens');
  const b = a.fork(war.y - 1, [{ y: war.y, t: 'block', key: war.key!, years: 60 }]); b.advance(war.y + 50);
  assert.equal(b.events.some(e => e.key === war.key && e.y >= war.y && e.data?.attacker !== undefined), false);
});

test('save codes reproduce a world with interventions', () => {
  const a = new Timeline({ ...cfg, name: 'Tëst 世界', people: 'Ona', culture: [0.5, 0, 0, 0, 0, 1] }); a.advance(300); a.command({ y: 0, t: 'tech', civ: 0, tech: 9, on: true }); a.advance(420); a.command({ y: 0, t: 'gift', civ: 1, amount: 1 }); a.advance(700);
  const code = encode({ cfg: a.cfg, cmds: a.cmds, year: a.head, mark: a.sim.fingerprint() }), s = decode(code), b = new Timeline(s.cfg, s.cmds); b.advance(s.year);
  assert.equal(b.sim.fingerprint(), s.mark); assert.equal(b.cfg.name, 'Tëst 世界'); assert.ok(code.length < 700, `code is ${code.length} characters`);
});

test('bad save codes are refused with a reason', () => {
  assert.throws(() => decode('hello'), /not a world code/); assert.throws(() => decode('CA9.abcd'), /engine version 9/); assert.throws(() => decode('CA1.abcd'), /damaged/);
  const wild = decode(encode({ cfg: { ...cfg, size: 9999, peoples: -4, wet: NaN }, cmds: [{ y: 5, t: 'nonsense' } as never], year: 1e9 })); assert.equal(wild.cfg.size, 48); assert.equal(wild.cfg.peoples, 1); assert.equal(wild.cmds.length, 0); assert.equal(wild.year, 20000);
});

test('the luck test compares worlds where the decision really differed', () => {
  const a = new Timeline(cfg); a.advance(1500); const war = a.events.find(e => e.k === 'war' && e.data?.attacker !== undefined && e.w >= 3)!, s = a.seed(war.y - 1), undo: Parameters<typeof replicate>[1] = [{ y: war.y, t: 'block', key: war.key!, years: 80 }];
  let differ = 0; for (let r = 1; r <= 4; r++) { const x = replicate(s, [], 60, r, war.c[0]), y = replicate(s, undo, 60, r, war.c[0]); if (x.pop !== y.pop) differ++; assert.deepEqual(x, replicate(s, [], 60, r, war.c[0]), 'replicates are reproducible'); }
  assert.equal(differ, 4);
});
