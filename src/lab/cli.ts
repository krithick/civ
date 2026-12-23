/**
 * Headless lab. Run whole histories without a browser.
 *   npm run lab -- run --seed 7 --years 3000
 *   npm run lab -- soak --seeds 12 --years 3000
 */
import { Sim } from '../engine/sim.ts';
import { DEFAULT_CONFIG } from '../engine/state.ts';
import { ERAS, GOVS, TECHS } from '../engine/data.ts';

const args = process.argv.slice(2), mode = args[0] ?? 'run';
const opt = (k: string, d: number) => { const i = args.indexOf('--' + k); return i >= 0 ? Number(args[i + 1]) : d; };
const f = (x: number, w = 7) => (x >= 1e9 ? (x / 1e9).toFixed(2) + 'B' : x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'k' : x.toFixed(x < 10 ? 2 : 0)).padStart(w);

function run(seed: number, years: number, verbose: boolean) {
  const t0 = performance.now(), S = new Sim({ ...DEFAULT_CONFIG, seed, peoples: opt('peoples', 6) }), kinds: Record<string, number> = {}, big: string[] = [], gov: Record<string, number> = {}, eraAt: number[] = [];
  if (verbose) console.log('year     pop  towns civs wars techs era        urban  gdp/hd school happy gini dens  psi  soil wood  co2 warm faiths');
  for (let y = 1; y <= years; y++) {
    S.step();
    for (const e of S.out) { kinds[e.k] = (kinds[e.k] ?? 0) + 1; if (e.w >= 4 && verbose && args.includes('--events')) big.push(`${String(e.y).padStart(5)} ${e.txt}`); }
    S.out.length = 0;
    const cs = S.st.civs.filter(c => c.alive), top = Math.max(0, ...cs.map(c => c.era)); while (eraAt.length <= top) eraAt.push(y);
    if (y % 100 === 0) for (const c of cs) gov[GOVS[c.gov].name] = (gov[GOVS[c.gov].name] ?? 0) + 1;
    if (verbose && (y % opt('every', 250) === 0 || y === 25 || y === 100)) {
      const w = S.st.world, avg = (k: 'school' | 'happy' | 'gini' | 'density' | 'psi') => cs.reduce((a, c) => a + c[k] * c.pop, 0) / w.pop, tech = Math.max(...cs.map(c => c.tech.reduce((a, b) => a + b, 0)));
      console.log(`${String(y).padStart(4)} ${f(w.pop)} ${String(S.live().length).padStart(6)} ${String(cs.length).padStart(4)} ${String(w.wars).padStart(4)} ${String(tech).padStart(5)} ${ERAS[top].padEnd(12)} ${w.urban.toFixed(2)} ${f(w.gdp / w.pop)}   ${avg('school').toFixed(2)}  ${avg('happy').toFixed(0).padStart(3)}  ${avg('gini').toFixed(2)} ${avg('density').toFixed(2)} ${avg('psi').toFixed(2)}  ${w.soil.toFixed(2)} ${w.wood.toFixed(2)} ${S.st.co2.toFixed(0).padStart(4)} ${S.st.warm.toFixed(1).padStart(4)} ${S.st.faiths.filter(q => q.souls > 0 && !q.folk).length}`);
    }
  }
  const ms = performance.now() - t0;
  if (verbose) { console.log(big.join('\n')); console.log('events', JSON.stringify(kinds)); console.log('governments (civ-centuries)', JSON.stringify(gov)); }
  console.log(`seed ${seed}: ${years} years in ${(ms / 1000).toFixed(1)}s, pop ${f(S.st.world.pop, 0)}, civs ${S.st.civs.filter(c => c.alive).length}/${S.st.civs.length}, eras ${eraAt.map((y, i) => `${ERAS[i].slice(0, 5)}@${y}`).join(' ')}, techs ${S.st.world.techs}/${TECHS.length}, ${S.fingerprint()}`);
  return S;
}
if (mode === 'soak') for (let i = 1; i <= opt('seeds', 8); i++) run(i * 101, opt('years', 3000), false);
else run(opt('seed', DEFAULT_CONFIG.seed), opt('years', 3000), true);
