/** Watch AI rulers play each other: node src/lab/rulers.ts <seed> <years> [isles 0-1] [--events] */
import { Sim } from '../engine/sim.ts';
import { DEFAULT_CONFIG } from '../engine/state.ts';
import type { Command } from '../engine/state.ts';
import { STYLES, style } from '../engine/rulers.ts';
import { ERAS } from '../engine/data.ts';

const [seed, years, isles] = process.argv.slice(2).map(Number);
const S = new Sim({ ...DEFAULT_CONFIG, seed: seed || 1, size: 24, peoples: 8, play: { start: 1 }, ...(isles > 0 ? { isles } : {}) });
const due = new Map<number, Command[]>(), t0 = performance.now(), n: Record<string, number> = {}, refused: Record<string, number> = {}, big: string[] = [];
const KINDS: [string, RegExp][] = [['war', /goes to war/], ['alliance', /swear an alliance/], ['trade', /sign a trade pact/], ['peace', /^Peace|make peace/], ['joined', /honours/], ['deserted', /will not fight/], ['betrayal', /breaks its word/], ['tribute', /tribute/], ['refused', /turns down/], ['battle', /in the field/], ['seabattle', /from the sea/], ['siegefail', /holds out/], ['colony', /plants a colony/], ['gift', /gift/], ['captured', / takes .* from | storms |falls and /]];

for (let y = 1; y <= years; y++) {
  S.next(due);
  for (const e of S.out) {
    for (const [k, re] of KINDS) if (re.test(e.txt)) { n[k] = (n[k] ?? 0) + 1; break; }
    if (e.w >= 4 && ['war', 'fall', 'pact', 'culture', 'split'].includes(e.k)) big.push(`${e.y} ${e.txt}`);
  }
  S.out.length = 0;
  for (const r of S.replies) refused[r.why] = (refused[r.why] ?? 0) + 1;
  S.replies.length = 0;
  if (y % Math.floor(years / 6)) continue;
  const g = S.st.game!, rels = Object.values(S.st.rels), sum = (q: number[]) => q[1] + q[2] + q[3] + q[4] + q[5];
  const top = g.score.slice(0, 4).map(q => { const c = S.st.civs[q[0]]; return `${c.name} ${sum(q).toFixed(0)} ${STYLES[style(S, c)]} ${ERAS[c.era].slice(0, 5)} t${c.towns} $${(c.treasury / Math.max(1, c.gdp)).toFixed(2)}`; }).join('; ');
  console.log(`y${y} civs ${S.st.civs.filter(c => c.alive).length} towns ${S.live().length} forces ${g.forces.length} men ${Math.round(g.forces.reduce((a, f) => a + f.men, 0))} ships ${g.forces.reduce((a, f) => a + f.ships, 0).toFixed(0)} wars ${rels.filter(r => r.war).length} allies ${rels.filter(r => r.ally).length} | ${top}`);
}
console.log(`seed ${seed} isles ${isles || 0}: ${((performance.now() - t0) / years).toFixed(1)} ms a year`, JSON.stringify(n), S.fingerprint());
if (process.argv.includes('--events')) console.log(big.slice(-25).join('\n'));
