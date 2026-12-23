/** Play a city without a screen: node src/lab/city.ts <seed> <start year> <years> <plan 0|1> [size rank] */
import { Timeline } from '../engine/timeline.ts';
import { DEFAULT_CONFIG } from '../engine/state.ts';
import { BT, CITY_GOODS, STATUS } from '../engine/citydata.ts';
import { ground, layout, stores } from '../engine/city.ts';
import { N } from '../engine/citydata.ts';
import { steward } from '../engine/steward.ts';
import { popOf } from '../engine/economy.ts';

const [seed, start, years, plan, rank] = process.argv.slice(2).map(Number), T = new Timeline({ ...DEFAULT_CONFIG, seed: seed || 1931, size: 24 }); T.advance(start || 300);
const ts = [...T.sim.live()].sort((a, b) => popOf(b) - popOf(a)), t = ts[Math.min(ts.length - 1, rank || 0)], t0 = performance.now();
T.command({ t: 'city', y: 0, k: 0, town: t.id, a: ['charter', plan] }); const t1 = performance.now(); T.command({ t: 'city', y: 0, k: 0, town: t.id, a: ['auto', 1] });
const c = T.sim.cityOf(t.id)!, show = (full = false) => { const S = T.sim, L = layout(S, c), n: Record<string, number> = {}; for (const b of c.b) n[BT[b.t].key] = (n[BT[b.t].key] ?? 0) + 1; const bad: Record<string, number> = {}, h = c.hist.at(-1); for (const b of c.b) if (b.s > 1) { const k = `${BT[b.t].key}: ${STATUS[b.s]}`; bad[k] = (bad[k] ?? 0) + 1; }
  console.log(`y${S.st.year} coin ${c.coin.toFixed(0)}${h ? ` (${h[3] - h[4] + h[5]}/yr)` : ''} pop ${c.pop.map(p => p.toFixed(0)).join('/')} homes ${n.house} mood ${c.mood.toFixed(2)} goal ${c.goal} jam ${Math.max(...L.load).toFixed(0)}`);
  if (full) console.log(`   ${Object.entries(n).map(([k, v]) => k + ' ' + v).join(', ')}\n   ${c.stock.map((v, g) => (v > 0.5 || c.used[g] > 0.05 ? `${CITY_GOODS[g].key} ${v.toFixed(0)}/${(c.made[g] - c.used[g]).toFixed(1)}${c.trade[g][0] ? 'xBS'[c.trade[g][0]] : ''}` : '')).filter(Boolean).join(' ')}\n   ${Object.entries(bad).map(([k, v]) => `${k} x${v}`).join('; ')}\n   give ${c.give.map(x => x.toFixed(2)).join(' ')} cap ${stores(S, c)}`); };
console.log(`${t.name}, region ${popOf(t).toFixed(0)}, charter took ${(t1 - t0).toFixed(0)} ms`); show(true); const s0 = performance.now(); for (let y = 0; y < years; y++) { T.ticks(36); if ((y + 1) % Math.max(1, Math.floor(years / 5)) === 0) show(y === years - 1); } const ms = performance.now() - s0;
console.log(`${(ms / years).toFixed(1)} ms a year (${c.b.length} buildings)`); for (const e of T.events.filter(e => e.k === 'city').slice(0, 14)) console.log('  ', e.y, e.txt);
if (process.argv.includes('--why')) { steward(T.sim, c, 400, false, m => console.log('   why:', m)); }
if (process.argv.includes('--map')) { const G = ground(T.sim.planet, T.cfg.seed, t.cell), L = layout(T.sim, c); for (let y = 0; y < N; y++) { let r = ''; for (let x = 0; x < N; x++) { const i = y * N + x, o = L.occ[i]; r += o >= 0 ? BT[c.b[o].t].key[0] : c.road[i] ? '+' : G.kind[i] === 1 ? '~' : G.kind[i] === 2 ? (G.vein[i] ? '*' : '^') : G.vein[i] ? 'v' : G.tree[i] ? 't' : '.'; } console.log(r); } }
