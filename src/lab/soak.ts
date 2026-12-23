/** Run several seeds side by side, one worker per core, and print one line of outcomes for each. */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Sim } from '../engine/sim.ts';
import { DEFAULT_CONFIG } from '../engine/state.ts';
import { ERAS, GOVS } from '../engine/data.ts';

if (isMainThread) {
  const n = Number(process.argv[2] ?? 8), years = Number(process.argv[3] ?? 3000), jobs = Array.from({ length: n }, (_, i) => (i + 1) * 101);
  await Promise.all(Array.from({ length: Math.min(n, availableParallelism()) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { years } }), next = () => { const s = jobs.shift(); if (s === undefined) { void w.terminate(); done(); } else w.postMessage(s); };
    w.on('message', (m: string) => { console.log(m); next(); }); w.on('error', fail); next();
  })));
} else parentPort!.on('message', (seed: number) => {
  const S = new Sim({ ...DEFAULT_CONFIG, seed }), k: Record<string, number> = {}, era: number[] = [], gov: Record<string, number> = {}, alive: number[] = [], t = performance.now(); let conquests = 0, psi = 0;
  for (let y = 1; y <= workerData.years; y++) {
    S.step(); for (const e of S.out) { k[e.k] = (k[e.k] ?? 0) + 1; if (/falls and|storms|takes .* from/.test(e.txt)) conquests++; } S.out.length = 0;
    const cs = S.st.civs.filter(c => c.alive), top = Math.max(0, ...cs.map(c => c.era)); while (era.length <= top) era.push(y);
    if (y % 100 === 0) for (const c of cs) { gov[GOVS[c.gov].name.split(' ').pop()!] = (gov[GOVS[c.gov].name.split(' ').pop()!] ?? 0) + 1; psi = Math.max(psi, c.psi); }
    if (y % 500 === 0) alive.push(cs.length);
  }
  const w = S.st.world, cs = S.st.civs.filter(c => c.alive), avg = (q: 'happy' | 'gini') => cs.reduce((a, c) => a + c[q] * c.pop, 0) / w.pop;
  parentPort!.postMessage(`${seed}: ${((performance.now() - t) / 1000).toFixed(1)}s pop ${(w.pop / 1e6).toFixed(0)}M gdp/hd ${(w.gdp / w.pop).toFixed(0)} happy ${avg('happy').toFixed(0)} gini ${avg('gini').toFixed(2)} co2 ${S.st.co2.toFixed(0)} +${S.st.warm.toFixed(1)}C | civs@500y ${alive.join(',')} of ${S.st.civs.length} | ${era.slice(1).map((y, i) => `${ERAS[i + 1].slice(0, 4)}@${y}`).join(' ')} | war ${k.war} taken ${conquests} split ${k.split} fall ${k.fall} revolt ${k.revolt} famine ${k.famine} plague ${k.plague} faith ${k.faith} | ${Object.entries(gov).map(([a, b]) => a + ' ' + b).join(', ')}`);
});
