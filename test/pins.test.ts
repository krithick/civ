/** Worlds that players may already have. If one of these fails, a saved game would wake up in a different history.
 *  A new rule belongs behind a new setting, with a new line here. Never change a line that has been released. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import type { WorldConfig } from '../src/engine/state.ts';

const W: Record<string, [Partial<WorldConfig>, Record<number, string>]> = {
  'an architect’s world': [{ seed: 7, size: 20, peoples: 5 }, { 300: 'd1abc513ce65fd39', 700: 'b6df1de1795f7a8f', 1100: 'dddeb1dd6ce6e337' }],
  'islands': [{ seed: 21, size: 20, isles: 0.5, peoples: 7, play: { start: 1 } }, { 300: 'e4ab233fb9caefd7', 600: '487b8db93a525645', 900: '3b5b12ac05f81073' }],
  'with weapons': [{ seed: 21, size: 20, isles: 0.5, peoples: 8, arms: true, play: { start: 1 } }, { 300: 'c417dca18f7ba380', 600: 'a0dcb6796ef953f3', 900: '0c95a5396feb795e' }],
  'with kinds of army': [{ seed: 33, size: 20, land: 'one', peoples: 7, arms: true, units: true, play: { start: 1 } }, { 300: '7f168f9181acfb0d', 600: '114b5426b1c4cf3e', 900: 'cf4abe09d3136c93' }],
  'with raw materials': [{ seed: 33, size: 20, land: 'one', peoples: 7, arms: true, units: true, supply: true, play: { start: 1 } }, { 300: '91cd97a5c444c95e', 600: 'e82258f80a93296d', 900: '6e352c224cf78bb3' }],
  'the real Earth of the first peoples': [{ seed: 4, size: 32, land: 'earth', peoples: 12, arms: true, units: true, supply: true, play: { start: 1 } }, { 200: '8dbbd9e422a3188b', 400: '875160f004be4f79', 600: '94609c03c9604db2' }],
  'today’s Earth': [{ seed: 2026, size: 32, land: 'earth', nations: true, conflict: 0.6, arms: true, units: true, supply: true, play: { start: 1 } }, { 3: 'cd245ae9592a1e12', 10: '04d6a5a9612f21a7', 20: '86db186ab814d74f' }],
  'ages that are earned': [{ seed: 2063, size: 24, land: 'one', ocean: 0.7, peoples: 8, founders: 3000, arms: true, units: true, supply: true, ages: true, play: { start: 120 } }, { 120: '9aa86639c37af3a3', 350: '9c370aff484a4206', 650: '3f0b31d2c0911eae' }],
};
for (const [name, [cfg, pins]] of Object.entries(W)) test(`a released world is unchanged: ${name}`, () => { const T = new Timeline({ ...DEFAULT_CONFIG, ...cfg }); for (const [y, print] of Object.entries(pins)) { T.advance(+y); assert.equal(T.sim.fingerprint(), print, `year ${y}: a released world has changed`); } });
