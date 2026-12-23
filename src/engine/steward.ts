/**
 * The steward: a rule-based town planner. It lays out settlements that already stand when a player takes charge,
 * keeps building while they are away if asked to, and doubles as the bot the balance tests play with.
 */
import { clamp, sqrt } from './dmath.ts';
import { BI, BT, CITY_GOODS, GI, MAKER, N, SI, ST, TIERS } from './citydata.ts';
import type { Bt } from './citydata.ts';
import type { Sim } from './sim.ts';
import { ROAD_COST, at, ground, inside, knows, labour, layout, market, order, pace, pay, put, refuse, regionDeposits, rim, roadCap } from './city.ts';
import { TX } from './data.ts';
import type { City, Ground, Layout } from './city.ts';

/** Streets run on a lattice around the hall: blocks are four tiles wide and twelve deep. */
const MX = 5, MY = 13;
const lane = (G: Ground, x: number, y: number) => { const a = (((x - G.cx + 2) % MX) + MX) % MX, b = (((y - G.cy + 2) % MY) + MY) % MY; return a === 0 || b === 0; };
const slot = (G: Ground, x: number, y: number, s: number) => { const a = (((x - G.cx + 2) % MX) + MX) % MX, b = (((y - G.cy + 2) % MY) + MY) % MY; if (a < 1 || a + s > MX || b < 1 || b + s > MY) return false; return s === 2 ? (a === 1 || a === 3) && b % 2 === 1 : s === 1 ? true : s === 3 ? a === 1 || a === 2 : a === 1; };

/** Join a footprint to the network with the cheapest street, preferring the lattice. Returns the new tiles, or null. */
function connect(c: City, G: Ground, L: Layout, x: number, y: number, s: number): number[] | null {
  const cost = new Float64Array(N * N).fill(1e9), prev = new Int32Array(N * N).fill(-1), body = new Set<number>(); for (let q = 0; q < s; q++) for (let r = 0; r < s; r++) body.add(at(x + r, y + q));
  const buckets: number[][] = [[]], put2 = (i: number, d: number, p: number) => { if (d >= cost[i]) return; cost[i] = d; prev[i] = p; (buckets[d] ??= []).push(i); };
  const step = (i: number) => { const X = i % N, Y = (i - X) / N; if (!inside(X, Y) || body.has(i) || G.kind[i] || L.occ[i] >= 0) return -1; return c.road[i] ? 1 : lane(G, X, Y) ? 2 : 7; };
  rim(x, y, s, i => { const d = step(i); if (d >= 0) put2(i, d, -1); });
  for (let d = 0; d < buckets.length && d < 160; d++) for (const i of buckets[d] ?? []) { if (cost[i] !== d) continue; if (c.road[i] && L.dist[i] >= 0) { const o: number[] = []; for (let j = i; j >= 0; j = prev[j]) if (!c.road[j]) o.push(j); return o; } const X = i % N; for (const j of [X > 0 ? i - 1 : -1, X < N - 1 ? i + 1 : -1, i - N, i + N]) if (j >= 0 && j < N * N) { const e = step(j); if (e >= 0) put2(j, d + e, i); } }
  return null;
}

/** Land that streets could reach from the present network without a bridge. */
function reachable(c: City, G: Ground, L: Layout): Uint8Array { const o = new Uint8Array(N * N), Q: number[] = []; for (let i = 0; i < N * N; i++) if (c.road[i] && L.dist[i] >= 0) { o[i] = 1; Q.push(i); } for (let q = 0; q < Q.length; q++) { const i = Q[q], x = i % N, y = (i - x) / N; for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const j = at(X, Y); if (inside(X, Y) && !o[j] && !G.kind[j] && L.occ[j] < 0) { o[j] = 1; Q.push(j); } } } return o; }

/** Best place for a building, or null. Scores every anchor first, then tests from the best down. */
function find(S: Sim, c: City, T: Bt, L: Layout, G: Ground, land: Uint8Array, near?: [number, number]): [number, number] | null {
  const free = T.site === 'vein' || T.site === 'hill' || T.site === 'water', [tx, ty] = near ?? [G.cx, G.cy], list: [number, number, number][] = [];
  const like = T.smoke && T.smoke > 0.7 ? 19 : T.size === 4 && (T.cat === 'food' || T.cat === 'crafts') ? 15 : T.cat === 'crafts' || T.cat === 'food' || T.cat === 'materials' ? 11 : T.key === 'depot' ? 13 : 0;
  let sum: Int32Array | null = null; if (T.site === 'trees') { sum = new Int32Array((N + 1) * (N + 1)); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) sum[(y + 1) * (N + 1) + x + 1] = (G.tree[at(x, y)] && L.occ[at(x, y)] < 0 && !c.road[at(x, y)] ? 1 : 0) + sum[y * (N + 1) + x + 1] + sum[(y + 1) * (N + 1) + x] - sum[y * (N + 1) + x]; }
  for (let y = 1; y + T.size < N; y++) for (let x = 1; x + T.size < N; x++) {
    const i = at(x, y); if ((!free && (G.kind[i] || !slot(G, x, y, T.size))) || L.occ[i] >= 0 || c.road[i]) continue; const d = sqrt((x + T.size / 2 - tx) ** 2 + (y + T.size / 2 - ty) ** 2); if (d > 36) continue;
    let v = like ? -Math.abs(d - like) : -d; if (T.key === 'house') v += 9 * L.land[i];
    if (sum) { const x0 = Math.max(0, x - 5), y0 = Math.max(0, y - 5), x1 = Math.min(N, x + 7), y1 = Math.min(N, y + 7), n = sum[y1 * (N + 1) + x1] - sum[y0 * (N + 1) + x1] - sum[y1 * (N + 1) + x0] + sum[y0 * (N + 1) + x0]; if (n < 14) continue; v += Math.min(1, n / 30) * 9; }
    if (free) for (let q = 0; q < T.size; q++) for (let r = 0; r < T.size; r++) if (lane(G, x + r, y + q)) v -= 0.4;
    list.push([v, x, y]);
  }
  list.sort((a, b) => b[0] - a[0] || a[2] - b[2] || a[1] - b[1]); for (const [, x, y] of list) { let ok = false; rim(x, y, T.size, i => { if (land[i]) ok = true; }); if (ok && !refuse(S, c, T.id, x, y) && connect(c, G, L, x, y, T.size)) return [x, y]; } return null;
}

/** 1 built, 2 worth building but saving up for it, 0 no way to build it here. */
type Act = 0 | 1 | 2;

/** Do one useful thing. Returns false when nothing is worth doing or affordable yet. */
export function steward(S: Sim, c: City, homes: number, free = false, say?: (m: string) => void): boolean {
  const L = layout(S, c), n: Record<string, number> = {}; for (const b of c.b) n[BT[b.t].key] = (n[BT[b.t].key] ?? 0) + 1;
  const G = ground(S.planet, S.cfg.seed, S.st.towns[c.town].cell), count = (k: string) => n[k] ?? 0, pop = c.pop, all = pop.reduce((a, b) => a + b, 0), houses = count('house'), deps = regionDeposits(S, S.st.towns[c.town]), cap = L.store;
  let open: Uint8Array | null = null, lack = houses < 5, unskilled = false, room = 0; const ease = labour(S, c), busy = [0, 0, 0, 0, 0, 0], seats: Record<string, number> = {}; for (const b of c.b) { const T = BT[b.t]; if (b.t === BI.house) room += TIERS[b.k].homes; if (T.work && b.on) busy[T.work[0]] += T.work[1] * ease; if (T.service) seats[T.service] = (seats[T.service] ?? 0) + T.cap!; }
  const hands = (T: Bt) => { if (!T.work || c.have[T.work[0]] - busy[T.work[0]] >= T.work[1] * ease * 0.8) return true; lack = true; if (!T.work[0]) unskilled = true; say?.(`${T.key} lacks hands of class ${T.work[0]}`); return false; };
  const made = (g: number) => { const key = CITY_GOODS[g].key; let r = 0; c.b.forEach((b, k) => { const m = BT[b.t].make[key]; if (m && b.on) r += m * (BT[b.t].site === 'trees' || BT[b.t].site === 'soil' ? L.site[k] : 1) * Math.max(0.5, L.haul[k] || 0.8) * pace(S, c, BT[b.t]); }); return r; }, eats = (g: number) => { const key = CITY_GOODS[g].key; let r = 0; for (const b of c.b) if (b.on) r += (BT[b.t].use[key] ?? 0) * pace(S, c, BT[b.t]); return r * 0.85; };
  const top = pop.reduce((m, p, k) => (p > 25 ? k : m), 0), aim = top < 5 && TIERS[top + 1].tech.every(t => knows(S, c, t)) ? top + 1 : top, plan = Math.max(all, Math.min(homes, houses + 4) * 11), port = count('caravan') + count('harbour');

  const raise = (key: string, near?: [number, number], depth = 0): Act => {
    const T = BT[BI[key]]; if (!knows(S, c, T.tech)) return 0; if (!hands(T)) return 2;
    if (!free) for (const m in T.mats) if (c.stock[GI[m]] < T.mats[m]) { if (depth < 3 && made(GI[m]) < 0.3) { const a = supply(GI[m], 0.4, depth + 1); if (a === 1) return 1; } return 2; } if (c.coin < T.coin && !free) return 2;
    const p = find(S, c, T, L, G, (open ??= reachable(c, G, L)), near); if (!p) { say?.(`no site for ${key}`); return 0; } const way = connect(c, G, L, p[0], p[1], T.size); if (!way) { say?.(`no road to ${key}`); return 0; } if (c.coin < T.coin + way.length * ROAD_COST[1] && !free) return 2;
    for (const i of way) { c.road[i] = 1; if (!free) c.coin -= ROAD_COST[1]; } if (!free) pay(c, T); put(c, T.id, p[0], p[1]); say?.(`built ${key} at ${p}`); return 1;
  };
  /** Bring in what the land cannot give. */
  const fetch = (g: number, rate: number): Act => { if (!market(S, c).routes) return 0; if (!port) return raise('harbour') || raise('caravan'); if (c.trade[g][0] === 1) return 0; c.trade[g] = [1, Math.round(clamp(rate * 30, 6, 45))]; return 1; };
  /** Make sure `rate` of a good arrives each tick, building its chain from the source up. */
  const supply = (g: number, rate: number, depth = 0): Act => {
    if (made(g) >= rate || depth > 4) return 0; const T = BT[g === GI.coal && (!deps.includes(5) || !knows(S, c, 'iron')) ? BI.charcoal : MAKER[g]];
    if (!knows(S, c, T.tech) || (T.site === 'vein' && !T.veins!.some(v => deps.includes(v))) || (T.site === 'trees' && count(T.key) > 3 && made(g) < count(T.key) * 0.3)) return fetch(g, rate);
    if (!hands(T)) return 2; const k = Math.min(3, Math.ceil(rate / (Object.values(T.make)[0] * pace(S, c, T)))); for (const q in T.use) { const a = supply(GI[q], T.use[q] * Math.max(k, count(T.key)) * 0.75 * pace(S, c, T), depth + 1); if (a) return a; }
    return raise(T.key, undefined, depth) || fetch(g, rate);
  };
  const home = (): boolean => houses < homes * (unskilled ? 1.6 : 1) && (all > room * 0.52 || houses < 8) && (unskilled || c.fill[GI.fish] > 0.7 || houses < 8) && raise('house') === 1, need = (g: number) => { let r = 0; for (let q = 0; q < 6; q++) r += (TIERS[q].eat[CITY_GOODS[g].key] ?? 0) * pop[q]; return r * 1.15 + eats(g); };
  /** The uncovered home with the most uncovered neighbours: the best centre for a new service. */
  const gapAt = (bit: number): [number, [number, number]] | null => { const out = c.b.filter((b, q) => b.t === BI.house && L.gate[q] >= 0 && !(L.reach[q] & bit)); if (!out.length) return null; let best = out[0], m = -1; for (const a of out) { let q = 0; for (const b of out) if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 13) q++; if (q > m) { m = q; best = a; } } return [out.length, [best.x + 1, best.y + 1]]; };

  // --- losses first: shut what earns nothing, pull down what never will
  const last = c.hist[c.hist.length - 1], net = last ? last[3] + last[5] - last[4] : 0;
  if (c.coin < 250 && net < 0) { const k = c.b.findIndex((b, q) => b.c <= 0 && BT[b.t].site === 'trees' && L.site[q] < 0.15); if (k >= 0) { c.b.splice(k, 1); c.rev++; return true; } const idle = c.b.find(b => b.c <= 0 && b.on && BT[b.t].upkeep > 0.4 && (b.s === ST.INPUT || b.s === ST.HANDS || b.s === ST.SITE || b.s === ST.FULL) && b.e < 0.35); if (idle) { idle.on = 0; c.rev++; return true; } if (c.mood > 0.72 && c.tax < 1.3) { c.tax = Math.min(1.3, c.tax + 0.1); return true; }
    if (c.coin < -100) { order(S, c, ['grant']); const twice = c.b.filter(b => b.on && b.c <= 0 && BT[b.t].service && BT[b.t].upkeep > 0.9 && (seats[BT[b.t].service!] - BT[b.t].cap!) > all).sort((a, b) => BT[b.t].upkeep - BT[a.t].upkeep || a.id - b.id)[0]; if (twice) { twice.on = 0; c.rev++; return true; } } }
  else if (c.coin > 600) { const shut = c.b.find(b => !b.on && BT[b.t].work && c.have[BT[b.t].work![0]] - busy[BT[b.t].work![0]] > BT[b.t].work![1]); if (shut) { shut.on = 1; c.rev++; return true; } }

  // --- then the ladder: food, planks, services in reach, goods for the classes we have, then for the next one
  if (lack) return home(); const steps: (() => Act)[] = [() => supply(GI.fish, Math.max(0.6, plan * 0.0042)), () => supply(GI.planks, houses > 40 ? 1.8 : 0.9)];
  // workshops standing idle for want of something say more than any forecast
  steps.push(() => { const dry = new Set<number>(); c.b.forEach(b => { if (b.on && b.s === ST.INPUT) for (const q in BT[b.t].use) if (c.stock[GI[q]] < 2) dry.add(GI[q]); }); for (const g of dry) { if (c.b.some(b => b.c > 0 && BT[b.t].make[CITY_GOODS[g].key])) continue; const a = supply(g, made(g) + 0.25); if (a) return a; } return 0; });
  for (let k = 0; k <= aim; k++) {
    steps.push(() => { for (const v of TIERS[k].need) { if (v === 'power') { if (c.power[0] < Math.max(60, c.power[1] * 1.15)) { const a = raise('wind') || raise('powerplant'); if (a) return a; } continue; } const T = BT.find(x => x.service === v)!, g = gapAt(1 << SI[v]); if (!knows(S, c, T.tech) || c.b.some(b => b.t === T.id && b.c > 0) || count(T.key) > 2 + (1.8 * all) / T.cap!) continue; if (g && g[0] > Math.max(1, houses * 0.07)) { const a = raise(T.key, g[1]); if (a) return a; } else if ((seats[v] ?? 0) < all * 0.95 && all > 60) { const a = raise(T.key); if (a) return a; } } return 0; });
    steps.push(() => { for (const g in TIERS[k].eat) { const i = GI[g], a = supply(i, Math.max(need(i), k > top ? 0.3 : 0.15)); if (a) return a; } return 0; });
    if (k === 1 && aim >= 2) steps.push(() => supply(GI.stone, 0.8)); if (k === 3 && aim >= 4) steps.push(() => supply(GI.steel, 1.4), () => supply(GI.coal, need(GI.coal)));
  }
  let short = false; for (let q = 0; q < steps.length; q++) { lack = false; const a = steps[q](); if (a === 1) return true; short ||= lack; if (a === 2) { say?.(`step ${q} waits${lack ? ' for hands' : ' for money or materials'}`); if (lack && home()) return true; if (!lack || q < 2) return trimmed(); } }
  if (all > 220 && count('guard') < 1 + all / 1800) { const a = raise('guard', gapAt(1 << SI.guard)?.[1]); if (a === 1) return true; }
  if (knows(S, c, 'engineering') && c.coin > 400) { let done = 0; const m = !!S.st.civs[S.st.towns[c.town].civ].tech[TX.engine]; for (let i = 0; i < N * N && done < 24; i++) if (c.road[i] === 1 && L.load[i] > roadCap(1, m)) { c.road[i] = 2; if (!free) c.coin -= ROAD_COST[2]; done++; } if (done) { c.rev++; return true; } }
  if ((short || all > room * 0.8) && home()) return true;
  if (c.b.filter((b, k) => BT[b.t].work && L.gate[k] >= 0 && L.haul[k] < 0.72).length > 3 && count('depot') < 1 + houses / 30) { let x = 0, y = 0, m = 0; c.b.forEach((b, k) => { if (BT[b.t].work && L.haul[k] < 0.72) { x += b.x; y += b.y; m++; } }); if (raise('depot', [x / m, y / m]) === 1) return true; }
  if (!port && market(S, c).routes && (raise('harbour') || raise('caravan')) === 1) return true;
  const want = TIERS[aim].land, poor: [number, number][] = []; c.b.forEach((b, q) => { if (b.t === BI.house && L.value[q] < want) poor.push([b.x, b.y]); }); if (poor.length > houses * 0.35 && count('park') < 1 + houses / 8 && count('park') * 40 < all && raise('park', poor[Math.floor(poor.length / 2)]) === 1) return true;
  if (c.coin > 9000 && c.stock[GI.stone] >= 80 && !count('monument') && raise('monument') === 1) return true;
  return trimmed();

  /** Sell what piles up in the stores. */
  function trimmed(): boolean { if (!port) return false; for (let g = 0; g < CITY_GOODS.length; g++) { const lv = Math.round(cap * 0.45); if (c.trade[g][0] !== 2 && c.stock[g] > cap * 0.75 && made(g) > 0) { c.trade[g] = [2, lv]; return true; } } return false; }
}
