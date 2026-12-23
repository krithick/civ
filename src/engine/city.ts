/**
 * The city layer. A governed settlement gets a tile map that runs 36 ticks a year inside the world simulation.
 * World to city: technology, deposits, soil, weather, prices, routes, plague, quake, flood and conquest.
 * City to world: crafts, food, trade, schools, health, buildings and mood of the region around it.
 */
import { clamp, hash, log, noise, sqrt, unit } from './dmath.ts';
import type { Planet } from './planet.ts';
import { TX, VALUE } from './data.ts';
import { ARMED, BI, BT, CITY_GOODS, GI, GOALS, MAKER, N, SERVICES, SI, ST, TICKS, TIERS, WORKING } from './citydata.ts';
import type { Bt } from './citydata.ts';
import { KINDS, UNITS, builds, made, none } from './units.ts';
import type { Sim } from './sim.ts';
import type { Settlement } from './state.ts';
import { steward } from './steward.ts';

export interface Bld { id: number; t: number; x: number; y: number; /** ticks of construction left */ c: number; /** open for business */ on: number; /** status index */ s: number; /** output, 0..1 */ e: number; fire: number; /** homes: residents, class, satisfaction, streak, held at this class */ p: number; k: number; m: number; g: number; h: number }
export interface City {
  town: number; born: number; coin: number; stock: number[]; tax: number; b: Bld[]; road: Uint8Array; next: number; rev: number;
  /** per good: 0 leave, 1 buy up to the level, 2 sell above it */
  trade: [number, number][]; glut: number[]; goal: number; earned: number; auto: number; grow: number; grant: number; undo: { b: number[]; r: number[]; pay: Record<string, number> }[];
  made: number[]; used: number[]; fill: number[]; serve: number[]; have: number[]; want: number[]; pop: number[]; power: [number, number]; mood: number; books: Record<string, number>; hist: number[][]; give: number[]; lost: number; /** weapons made so far this year, and soldiers armed by last year's */ arms?: number; forged?: number; /** armies built this year by kind, in soldiers' worth, and last year's in numbers */ mk?: number[]; built?: number[]; /** ore, coal and oil brought up this year, for the realm's store */ dug?: number[]; /** tick of the last raid from the air, negative when it was missiles */ hit?: number;
}
export interface Lane { a: number; b: number; g: number; n: number }
export interface Gov { sub: number; done: number; cities: City[]; lanes: Lane[] }

// ------------------------------------------------------------------- ground

export interface Ground { kind: Uint8Array; tree: Uint8Array; vein: Uint8Array; h: Float32Array; cx: number; cy: number; seaward: boolean }
const grounds = new Map<string, Ground>();
/** The land a town stands on, shaped by its place on the planet. Pure function of the world and the cell. */
export function ground(p: Planet, seed: number, cell: number): Ground {
  const key = `${seed}:${p.size}:${cell}:${p.elev[cell]}`, old = grounds.get(key); if (old) return old;
  const kind = new Uint8Array(N * N), tree = new Uint8Array(N * N), vein = new Uint8Array(N * N), h = new Float32Array(N * N), s = hash(seed, 600, cell), cx = N >> 1, cy = N >> 1;
  const P = p.pos, x0 = P[cell * 3], y0 = P[cell * 3 + 1], z0 = P[cell * 3 + 2], l = 1 / Math.max(1e-6, sqrt(x0 * x0 + z0 * z0)), ex = z0 * l, ez = -x0 * l, nx = -x0 * y0 * l, ny = sqrt(Math.max(0, 1 - y0 * y0)), nz = -z0 * y0 * l;
  const dir = (j: number): [number, number] => { const a = P[j * 3] - x0, b = P[j * 3 + 1] - y0, c = P[j * 3 + 2] - z0, e = a * ex + c * ez, n = a * nx + b * ny + c * nz, m = 1 / Math.max(1e-9, sqrt(e * e + n * n)); return [e * m, -n * m]; };
  let sx = 0, sy = 0, up = -1, upR = -1; for (let q = 0; q < 6; q++) { const j = p.nbr[cell * 6 + q]; if (j < 0) continue; const d = dir(j); if (!p.land[j]) { sx += d[0]; sy += d[1]; } else if (p.down[j] === cell && p.river[j] > upR) { upR = p.river[j]; up = j; } }
  const sm = sqrt(sx * sx + sy * sy), sea = p.coast[cell] > 0; if (sea && sm < 0.2) { sx = 1; sy = 0; } else if (sm > 0) { sx /= sm; sy /= sm; }
  const river = p.river[cell] > 0, a = river ? (p.down[cell] >= 0 ? dir(p.down[cell]) : [0, 1]) : [0, 1], b = river && up >= 0 ? dir(up) : [-a[0], -a[1]];
  let fx = a[0] - b[0], fy = a[1] - b[1]; const fm = sqrt(fx * fx + fy * fy); if (fm < 0.2) { fx = a[0]; fy = a[1]; } else { fx /= fm; fy /= fm; }
  const side = unit(s, 1) < 0.5 ? 1 : -1, wide = river ? clamp(1.1 + sqrt(p.river[cell]) * 0.16, 1.2, 2.6) : 0, lake: [number, number] = [cx + (unit(s, 2) < 0.5 ? -1 : 1) * (13 + 4 * unit(s, 3)), cy + (unit(s, 4) - 0.5) * 24];
  // hills stand away from the water
  const hills: [number, number, number][] = [], away: [number, number] = sea ? [-sx, -sy] : river ? [fy * side, -fx * side] : [cx - lake[0] > 0 ? 1 : -1, 0], nh = 2 + (p.elev[cell] > 0.15 ? 1 : 0) + (p.elev[cell] > 0.35 ? 1 : 0);
  for (let k = 0; k < nh; k++) { const t = (k - (nh - 1) / 2) * (1.5 / Math.max(1, nh - 1)) * 1.15, ux = away[0] - away[1] * t, uy = away[1] + away[0] * t, m = 1 / sqrt(ux * ux + uy * uy); hills.push([cx + ux * m * (22 + 3 * unit(s, 10, k)), cy + uy * m * (22 + 3 * unit(s, 11, k)), 5.5 + 3 * unit(s, 12, k)]); }
  const lush = p.wood[cell];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x - cx) / (N / 2), v = (y - cy) / (N / 2), w1 = noise(s, x / 9, y / 9, 0.5), w2 = noise(s + 1, x / 4, y / 4, 0.5), rc = sqrt((x - cx) ** 2 + (y - cy) ** 2);
    let wet = 0; if (sea) wet = Math.max(wet, u * sx + v * sy + 0.2 * w1 - 0.52); if (river) { const d = (x - cx) * -fy + (y - cy) * fx - side * 11 + 4.5 * noise(s + 2, (x * fx + y * fy) / 13, 0.5, 0.5); wet = Math.max(wet, (wide - Math.abs(d)) * 0.12); } if (!sea && !river) wet = Math.max(wet, (6.5 + 2 * w1 - sqrt((x - lake[0]) ** 2 + (y - lake[1]) ** 2)) * 0.1);
    let hill = 0; for (const [hx, hy, r] of hills) hill = Math.max(hill, 1.15 - sqrt((x - hx) ** 2 + (y - hy) ** 2) / r + 0.22 * w2);
    if (wet > 0 && rc > 5.5) { kind[i] = 1; h[i] = -clamp(wet * 4, 0.25, 1); } else if (hill > 0.32 && rc > 8) { kind[i] = 2; h[i] = 0.35 + clamp(hill - 0.3) * 3.4; } else h[i] = 0.05 * w1 + clamp(hill, 0, 0.32) * 0.5;
    if (kind[i] !== 1 && rc > 6.5 && 0.5 + 0.5 * noise(s + 3, x / 7, y / 7, 0.5) + 0.35 * w2 > 0.86 - 0.42 * Math.max(0.42, lush) && hill < 0.7) tree[i] = 1;
  }
  // one vein per kind of deposit; only those the region really has can be worked
  for (let d = 1; d <= 9; d++) {
    let bi = -1, bs = -1e9; const flat = d === 6 || d === 7 || d === 9, [hx, hy] = hills[d % hills.length], tx = flat ? cx + (unit(s, 20, d) - 0.5) * 40 : hx, ty = flat ? cy + (unit(s, 21, d) - 0.5) * 40 : hy;
    for (let y = 3; y < N - 3; y++) for (let x = 3; x < N - 3; x++) { const i = y * N + x, rc = sqrt((x - cx) ** 2 + (y - cy) ** 2); if (rc < 11 || vein[i] || (flat ? kind[i] !== 0 : kind[i] !== 2)) continue; let clear = 0, dry = 1; for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) { const j = i + q * N + r; if (kind[j] === 1) dry = 0; if (vein[j]) dry = 0; if (kind[j] === (flat ? 0 : 0)) clear++; } if (!dry) continue; const v = -0.5 * sqrt((x - tx) ** 2 + (y - ty) ** 2) - rc * 0.25 + Math.min(clear, flat ? 25 : 10) * 0.5; if (v > bs) { bs = v; bi = i; } }
    if (bi >= 0) for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) vein[bi + q * N + r] = d;
  }
  const out = { kind, tree, vein, h, cx, cy, seaward: sea }; if (grounds.size > 40) grounds.clear(); grounds.set(key, out); return out;
}

// ------------------------------------------------------------------- layout: everything that only changes when something is built

export interface Layout { rev: number; occ: Int32Array; dist: Int16Array; from: Int32Array; load: Float32Array; land: Float32Array; smoke: Float32Array; gate: Int32Array; haul: Float64Array; site: Float64Array; reach: Int32Array; value: Float64Array; store: number; deps: string }
const layouts = new WeakMap<City, Layout>();
/** Reuse a layout for a copy of the same city, for views that receive a fresh copy every moment. */
export const keepLayout = (c: City, L: Layout) => { if (L.rev === c.rev) layouts.set(c, L); };
export const at = (x: number, y: number) => y * N + x;
export const inside = (x: number, y: number, s = 1) => x >= 1 && y >= 1 && x + s <= N - 1 && y + s <= N - 1;
/** Tiles that touch a footprint's sides. */
export function rim(x: number, y: number, s: number, f: (i: number) => void) { for (let q = 0; q < s; q++) { f(at(x + q, y - 1)); f(at(x + q, y + s)); f(at(x - 1, y + q)); f(at(x + s, y + q)); } }

export const regionDeposits = (S: Sim, s: Settlement): number[] => { const d = new Set<number>(); for (const i of s.cells) if (S.st.dep[i]) d.add(S.st.dep[i]); return [...d].sort((a, b) => a - b); };
export const roadCap = (kind: number, modern: boolean) => (kind === 2 ? 28 : 12) * (modern ? 2 : 1);

export function layout(S: Sim, c: City): Layout {
  const t = S.st.towns[c.town], deps = regionDeposits(S, t), dk = deps.join() + (S.st.civs[t.civ].tech[TX.engine] ? 'm' : ''), old = layouts.get(c); if (old && old.rev === c.rev && old.deps === dk) return old;
  const G = ground(S.planet, S.cfg.seed, t.cell), nb = c.b.length, occ = new Int32Array(N * N).fill(-1), dist = new Int16Array(N * N).fill(-1), from = new Int32Array(N * N).fill(-1), load = new Float32Array(N * N), land = new Float32Array(N * N), smoke = new Float32Array(N * N), gate = new Int32Array(nb).fill(-1), haul = new Float64Array(nb), site = new Float64Array(nb).fill(1), reach = new Int32Array(nb), value = new Float64Array(nb);
  c.b.forEach((b, k) => { const s = BT[b.t].size; for (let q = 0; q < s; q++) for (let r = 0; r < s; r++) occ[at(b.x + r, b.y + q)] = k; });
  // roads joined to the hall, then distance to the nearest store on that network
  const joined = new Uint8Array(N * N), Q: number[] = [], spread = (seen: (i: number) => boolean, take: (i: number, j: number) => void) => { for (let q = 0; q < Q.length; q++) { const i = Q[q], x = i % N; for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) if (j >= 0 && j < N * N && c.road[j] && !seen(j)) { take(j, i); Q.push(j); } } };
  const hall = c.b.findIndex(b => b.t === BI.hall); if (hall >= 0) rim(c.b[hall].x, c.b[hall].y, 3, i => { if (c.road[i] && !joined[i]) { joined[i] = 1; Q.push(i); } }); spread(i => !!joined[i], j => (joined[j] = 1));
  Q.length = 0; let store = 0; c.b.forEach(b => { const T = BT[b.t]; if (!T.store || b.c > 0) return; let ok = b.t === BI.hall; rim(b.x, b.y, T.size, i => { if (joined[i]) { ok = true; if (dist[i] < 0) { dist[i] = 0; Q.push(i); } } }); if (ok) store += T.store; }); spread(i => dist[i] >= 0, (j, i) => { dist[j] = dist[i] + 1; from[j] = i; });
  c.b.forEach((b, k) => { let g = -1; rim(b.x, b.y, BT[b.t].size, i => { if (dist[i] >= 0 && (g < 0 || dist[i] < dist[g])) g = i; }); gate[k] = b.t === BI.hall ? at(b.x, b.y) : g; });
  // what the ground gives
  c.b.forEach((b, k) => { const T = BT[b.t]; if (T.site) site[k] = yieldAt(S, c, G, occ, deps, b.t, b.x, b.y); });
  // carts, and the jams they cause
  const modern = !!S.st.civs[t.civ].tech[TX.engine]; c.b.forEach((b, k) => { const T = BT[b.t]; if (gate[k] < 0 || b.t === BI.hall) return; let w = b.t === BI.house ? 0.12 * (b.k + 1) : 0; for (const q in T.use) w += T.use[q]; for (const q in T.make) w += T.make[q]; if (T.haul) w += T.haul * 1.5; for (let i = gate[k]; i >= 0; i = from[i]) load[i] += w; });
  c.b.forEach((b, k) => { const g = gate[k]; if (g < 0) return; let jam = 0; if (b.t !== BI.hall) for (let i = g; i >= 0; i = from[i]) jam = Math.max(jam, load[i] / roadCap(c.road[i], modern) - 1); haul[k] = b.t === BI.hall ? 1 : clamp(1.18 - dist[g] / 42 - 0.45 * clamp(jam), 0.3, 1); });
  // smoke and beauty make land value
  const cast = (b: Bld, r: number, a: number, into: Float32Array) => { const h = BT[b.t].size / 2, x0 = b.x + h, y0 = b.y + h; for (let y = Math.max(0, Math.floor(y0 - r)); y < Math.min(N, y0 + r); y++) for (let x = Math.max(0, Math.floor(x0 - r)); x < Math.min(N, x0 + r); x++) { const d = sqrt((x + 0.5 - x0) ** 2 + (y + 0.5 - y0) ** 2); if (d < r) into[at(x, y)] += a * (1 - d / r); } };
  for (const b of c.b) { const T = BT[b.t]; if (b.c > 0) continue; if (T.smoke && b.on) cast(b, 6 + T.smoke * 2.2, T.smoke * 0.24, smoke); if (T.beauty) cast(b, T.radius && !T.service ? T.radius : 9, T.beauty * 0.13, land); }
  for (let i = 0; i < N * N; i++) { const x = i % N, y = (i - x) / N; let water = 0; for (const [q, r] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const X = x + q, Y = y + r; if (X >= 0 && Y >= 0 && X < N && Y < N && G.kind[at(X, Y)] === 1) water = 0.07; } land[i] = clamp(0.38 + land[i] + water + (G.tree[i] && occ[i] < 0 ? 0.03 : 0) - smoke[i], 0, 1); }
  // which services reach which homes, walking along the roads
  const homes: [number, number[]][] = []; c.b.forEach((b, k) => { if (b.t !== BI.house) return; const g: number[] = []; rim(b.x, b.y, 2, i => { if (dist[i] >= 0) g.push(i); }); homes.push([k, g]); value[k] = (land[at(b.x, b.y)] + land[at(b.x + 1, b.y + 1)]) / 2; });
  const step = new Int16Array(N * N); c.b.forEach((b, k) => { const T = BT[b.t]; if (!T.service || b.c > 0 || gate[k] < 0) return; step.fill(-1); Q.length = 0; rim(b.x, b.y, T.size, i => { if (dist[i] >= 0 && step[i] < 0) { step[i] = 0; Q.push(i); } }); const R = T.radius!; spread(i => step[i] >= 0, (j, i) => (step[j] = step[i] + 1)); const bit = 1 << SI[T.service]; for (const [q, g] of homes) for (const i of g) if (step[i] >= 0 && step[i] <= R) { reach[q] |= bit; break; } });
  for (const [k] of homes) if (gate[k] >= 0) reach[k] |= 1 << SI.power;
  const L: Layout = { rev: c.rev, occ, dist, from, load, land, smoke, gate, haul, site, reach, value, store, deps: dk }; layouts.set(c, L); return L;
}

/** How well a building would work on this ground, 0 when it cannot work at all. */
export function yieldAt(S: Sim, c: City, G: Ground, occ: Int32Array, deps: number[], t: number, x: number, y: number): number {
  const T = BT[t], s = T.size; void c;
  if (T.site === 'water') { let w = 0; rim(x, y, s, i => { if (G.kind[i] === 1) w++; }); return w >= 2 ? 1 : 0; }
  if (T.site === 'hill') { let n = 0; for (let q = 0; q < s; q++) for (let r = 0; r < s; r++) if (G.kind[at(x + r, y + q)] === 2) n++; return n >= 3 ? 1 : 0; }
  if (T.site === 'vein') { let n = 0; for (let q = 0; q < s; q++) for (let r = 0; r < s; r++) { const v = G.vein[at(x + r, y + q)]; if (v && T.veins!.includes(v) && deps.includes(v)) n++; } return n >= 3 ? 1 : 0; }
  if (T.site === 'trees') { let n = 0; for (let q = y - 5; q < y + s + 5; q++) for (let r = x - 5; r < x + s + 5; r++) if (q >= 0 && r >= 0 && q < N && r < N && G.tree[at(r, q)] && !c.road[at(r, q)] && (occ[at(r, q)] < 0 || (r >= x && r < x + s && q >= y && q < y + s))) n++; return clamp(n / 30, 0, 1); }
  if (T.site === 'soil') return clamp(0.45 + 0.75 * S.planet.fert[S.st.towns[c.town].cell] * S.st.soil[S.st.towns[c.town].cell], 0.45, 1.25);
  return 1;
}

export const knows = (S: Sim, c: City, tech: string) => !tech || !!S.st.civs[S.st.towns[c.town].civ].tech[TX[tech]];
/** Null when a building may stand here, else the reason it may not. */
export function refuse(S: Sim, c: City, t: number, x: number, y: number, skip = -1): string | null {
  if (BT[t]?.arms && !S.cfg.arms) return 'Armies in this world make do without workshops. New worlds have them.'; if (BT[t]?.unit !== undefined && !S.cfg.units) return 'Armies in this world are all of one kind. New worlds have more.'; if (BT[t]?.unit !== undefined && !builds(S.st.civs[S.st.towns[c.town].civ], BT[t].unit!) && UNITS[BT[t].unit!].until && S.st.civs[S.st.towns[c.town].civ].tech[TX[UNITS[BT[t].unit!].until!]]) return 'Newer weapons have made this useless.';
  const T = BT[t]; if (!T || t === BI.hall) return 'This cannot be built.'; if (!knows(S, c, T.tech)) return 'Your civilization has not discovered this yet.'; if (!inside(x, y, T.size)) return 'Too close to the edge of the map.';
  const L = layout(S, c), G = ground(S.planet, S.cfg.seed, S.st.towns[c.town].cell), mining = T.site === 'hill' || T.site === 'vein';
  for (let q = 0; q < T.size; q++) for (let r = 0; r < T.size; r++) { const i = at(x + r, y + q); if (c.road[i]) return 'A road is in the way.'; if (L.occ[i] >= 0 && L.occ[i] !== skip) return 'Something already stands here.'; if (G.kind[i] === 1) return 'This is water.'; if (G.kind[i] === 2 && !mining) return 'Too steep. Only mines and quarries can work a hillside.'; }
  if (T.site && T.site !== 'soil' && yieldAt(S, c, G, L.occ, regionDeposits(S, S.st.towns[c.town]), t, x, y) <= 0.05) return { water: 'Place this beside water.', hill: 'Place this against a hillside.', trees: 'Place this near a forest.', vein: 'Place this on a deposit the region has.' }[T.site as 'water']!;
  if (T.key === 'monument' && c.b.some(b => b.t === t)) return 'One monument is enough for a town.';
  return null;
}
export const lacking = (c: City, T: Bt): string | null => { if (c.coin < T.coin) return `${Math.ceil(T.coin - c.coin)} more coins`; for (const k in T.mats) if (c.stock[GI[k]] < T.mats[k]) return `${Math.ceil(T.mats[k] - c.stock[GI[k]])} more ${CITY_GOODS[GI[k]].name.toLowerCase()}`; return null; };

// ------------------------------------------------------------------- founding and commands

export const MAKES = CITY_GOODS.length;
export function charter(S: Sim, s: Settlement, plan: boolean): City {
  const z = () => new Array(MAKES).fill(0), urban = (s.kids + s.adults + s.elders) * (1 - s.farm), era = S.st.civs[s.civ].era, G = ground(S.planet, S.cfg.seed, s.cell);
  const c: City = { town: s.id, born: S.st.year, coin: 900 + 500 * era, stock: z(), tax: 1, b: [], road: new Uint8Array(N * N), next: 1, rev: 1, trade: CITY_GOODS.map(() => [0, 20] as [number, number]), glut: z(), goal: 0, earned: 0, auto: 0, grow: 1, grant: -99, undo: [], made: z(), used: z(), fill: z(), serve: SERVICES.map(() => 0), have: [0, 0, 0, 0, 0, 0], want: [0, 0, 0, 0, 0, 0], pop: [0, 0, 0, 0, 0, 0], power: [0, 0], mood: 0.6, books: {}, hist: [], give: [0, 0, 0, 0, 0, 0, 0], lost: 0 };
  c.stock[GI.planks] = 40 + 10 * era; c.stock[GI.fish] = 30; if (knows(S, c, 'masonry')) c.stock[GI.stone] = 25 + 10 * era; if (knows(S, c, 'copper')) c.stock[GI.tools] = 4 * era;
  put(c, BI.hall, G.cx - 1, G.cy - 1).c = 0; for (const i of [...street(G.cx - 5, G.cy - 2, G.cx + 5, G.cy - 2), ...street(G.cx - 2, G.cy - 4, G.cx - 2, G.cy + 4)]) if (!G.kind[i]) c.road[i] = 1; // a crossroads to start from
  if (plan) {
    // A town that already stands: let the steward lay it out for its size, then let it settle down.
    const homes = Math.round(clamp(8 + 13 * log(1 + urban / 150), 8, 74)), purse = c.coin, keep = c.stock.slice(); c.coin = 1e9; 
    // Building is free while the town takes shape, but its people must really be fed, so no class outgrows its bakeries.
    c.stock = CITY_GOODS.map(() => 25); let rest = 0; for (let k = 0; k < 36 * (5 + 2 * era); k++) { c.coin = 1e6; if (rest > 0) rest--; else for (let q = 0; q < 4; q++) if (!steward(S, c, homes, true)) { rest = 7; break; } for (const b of c.b) if (b.c) { b.c = 0; c.rev++; } tick(S, c, true, k); }
    c.coin = purse + 400; c.stock = c.stock.map((v, g) => (c.made[g] > 0 ? 20 : v > 0 ? Math.min(v, 6) : 0) + keep[g]); c.undo = []; c.hist = []; c.earned = 0; c.books = {}; while (c.goal < GOALS.length && reached(S, c, c.goal)) c.goal++;
  }
  return c;
}
export function put(c: City, t: number, x: number, y: number): Bld { const b: Bld = { id: c.next++, t, x, y, c: BT[t].build, on: 1, s: ST.BUILD, e: 0, fire: 0, p: 0, k: 0, m: 0.5, g: 0, h: 0 }; c.b.push(b); c.rev++; return b; }
export function pay(c: City, T: Bt, into?: Record<string, number>) { c.coin -= T.coin; c.books.build = (c.books.build ?? 0) - T.coin; if (into) into.coin = (into.coin ?? 0) + T.coin; for (const k in T.mats) { c.stock[GI[k]] -= T.mats[k]; if (into) into[k] = (into[k] ?? 0) + T.mats[k]; } }
/** Tiles of an L-shaped street. */
export function street(x0: number, y0: number, x1: number, y1: number): number[] { const o: number[] = [], sx = x1 >= x0 ? 1 : -1, sy = y1 >= y0 ? 1 : -1; for (let x = x0; ; x += sx) { o.push(at(x, y0)); if (x === x1) break; } if (y1 !== y0) for (let y = y0 + sy; ; y += sy) { o.push(at(x1, y)); if (y === y1) break; } return o; }
export const ROAD_COST = [0, 1, 4];
/** Homes that fit a dragged rectangle, two tiles apart, in building order. */
export function plots(x0: number, y0: number, x1: number, y1: number): [number, number][] { const o: [number, number][] = [], dx = x1 >= x0 ? 2 : -2, dy = y1 >= y0 ? 2 : -2; for (let y = y0; dy > 0 ? y <= y1 : y >= y1; y += dy) for (let x = x0; dx > 0 ? x <= x1 : x >= x1; x += dx) o.push([x, y]); return o; }

/** Carry out one player command. Anything impossible is ignored, so a damaged save cannot corrupt a city. */
export function order(S: Sim, c: City, a: (number | string)[]) {
  const [op, ...r] = a, v = r.map(Number), int = (k: number) => (Number.isInteger(v[k]) ? v[k] : -1), done = { b: [] as number[], r: [] as number[], pay: {} as Record<string, number> }, keep = () => { if (done.b.length || done.r.length) { c.undo.push(done); if (c.undo.length > 12) c.undo.shift(); } };
  const G = ground(S.planet, S.cfg.seed, S.st.towns[c.town].cell), box = () => { const f = (q: number) => clamp(int(q), 0, N - 1); return [f(0), f(1), f(2), f(3)]; };
  switch (op) {
    case 'b': { const T = BT[int(0)]; if (!T || refuse(S, c, T.id, int(1), int(2)) || lacking(c, T)) return; pay(c, T, done.pay); done.b.push(put(c, T.id, int(1), int(2)).id); keep(); return; }
    case 'h': { const [x0, y0, x1, y1] = box(), T = BT[BI.house]; for (const [x, y] of plots(x0, y0, x1, y1)) { if (lacking(c, T)) break; if (refuse(S, c, T.id, x, y)) continue; pay(c, T, done.pay); done.b.push(put(c, T.id, x, y).id); } keep(); return; }
    case 'r': { const [x0, y0, x1, y1] = box(), kind = int(4) === 2 && knows(S, c, 'engineering') ? 2 : 1, L = layout(S, c); for (const i of street(x0, y0, x1, y1)) { const x = i % N, y = (i - x) / N; if (!inside(x, y) || G.kind[i] || L.occ[i] >= 0 || c.road[i] >= kind || c.coin < ROAD_COST[kind]) continue; if (!c.road[i]) done.r.push(i); c.road[i] = kind; c.coin -= ROAD_COST[kind]; done.pay.coin = (done.pay.coin ?? 0) + ROAD_COST[kind]; } c.rev++; keep(); return; }
    case 'd': { const [x0, y0, x1, y1] = box(), ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1); for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) c.road[at(x, y)] = 0; c.b = c.b.filter(b => { const T = BT[b.t], hit = b.x <= bx && b.x + T.size > ax && b.y <= by && b.y + T.size > ay; if (!hit || b.t === BI.hall) return true; refund(c, T, 0.5); return false; }); c.rev++; return; }
    case 'm': { const k = c.b.findIndex(b => b.id === int(0)), b = c.b[k]; if (!b || b.t === BI.hall || refuse(S, c, b.t, int(1), int(2), k)) return; b.x = int(1); b.y = int(2); b.c = Math.max(b.c, 1); c.rev++; return; }
    case 'undo': { const u = c.undo.pop(); if (!u) return; const ids = new Set(u.b); let n = 0; c.b = c.b.filter(b => { if (!ids.has(b.id)) return true; n++; return false; }); for (const i of u.r) if (c.road[i]) { c.road[i] = 0; n++; } const f = n / Math.max(1, u.b.length + u.r.length); for (const k in u.pay) if (k === 'coin') c.coin += u.pay[k] * f; else c.stock[GI[k]] += u.pay[k] * f; c.rev++; return; }
    case 'on': { const b = c.b.find(q => q.id === int(0)); if (b && b.t !== BI.hall && b.t !== BI.house) { b.on = int(1) ? 1 : 0; c.rev++; } return; }
    case 'hold': { const b = c.b.find(q => q.id === int(0)); if (b) b.h = int(1) ? 1 : 0; return; }
    case 'tax': c.tax = clamp(Number.isFinite(v[0]) ? v[0] : 1, 0, 2); return;
    case 'trade': { const g = int(0); if (c.trade[g]) c.trade[g] = [clamp(int(1), 0, 2), clamp(int(2), 0, 999)]; return; }
    case 'grow': c.grow = int(0) ? 1 : 0; return;
    case 'auto': c.auto = int(0) ? 1 : 0; return;
    case 'grant': { if (S.st.year - c.grant < 10) return; const n = grantSize(S, c); c.grant = S.st.year; c.coin += n; c.books.grant = (c.books.grant ?? 0) + n; const civ = S.st.civs[S.st.towns[c.town].civ]; civ.treasury *= 0.9; return; }
  }
}
const refund = (c: City, T: Bt, f: number) => { c.coin += T.coin * f; for (const k in T.mats) c.stock[GI[k]] += Math.floor(T.mats[k] * f); };
export const grantSize = (S: Sim, c: City) => 400 + 350 * S.st.civs[S.st.towns[c.town].civ].era;

// ------------------------------------------------------------------- the tick

/** Routes that will carry this town's trade right now, and what the border costs. */
export function market(S: Sim, c: City): { routes: number; tariff: number } {
  const t = S.st.towns[c.town]; let n = 0, tar = 0; for (const id of t.routes) { const r = S.st.routes[id]; if (!r?.live) continue; const o = S.st.towns[r.a === t.id ? r.b : r.a]; if (!o.alive) continue; if (o.civ === t.civ) { n++; continue; } const q = S.peek(t.civ, o.civ), la = S.st.civs[t.civ].laws[2], lb = S.st.civs[o.civ].laws[2]; if (q?.war || !la || !lb) continue; n++; if (la === 1 || lb === 1) tar += q?.trade ? 0.03 : 0.12; } return { routes: n, tariff: n ? tar / n : 0 };
}
export function priceOf(S: Sim, c: City, g: number): { buy: number; sell: number } { const G = CITY_GOODS[g], t = S.st.towns[c.town], f = clamp(t.price[G.world] / VALUE[G.world], 0.55, 2.6), x = market(S, c).tariff; return { buy: G.price * f * 1.25 * (1 + x) * (1 + 0.012 * Math.max(0, -c.glut[g])), sell: G.price * f * 0.82 * (1 - x) / (1 + 0.02 * Math.max(0, c.glut[g])) }; }
/** Technology lets the same work be done by fewer hands, and every pair of hands do more. */
export const labour = (S: Sim, c: City) => 1 / (1 + 0.14 * S.st.civs[S.st.towns[c.town].civ].era);
export function pace(S: Sim, c: City, T: Bt): number { const v = S.st.civs[S.st.towns[c.town].civ], k = (t: string) => (v.tech[TX[t]] ? 1 : 0); return T.cat === 'food' && T.size === 4 ? 1 + 0.15 * k('plough') + 0.25 * k('rotation') + 0.4 * k('agronomy') + 0.9 * k('fertiliser') : 1 + 0.07 * v.era + 0.2 * k('steam') + (T.key === 'mill' ? 0.3 * k('watermill') : 0); }
export const stores = (S: Sim, c: City) => Math.round(layout(S, c).store * (1 + 0.25 * S.st.civs[S.st.towns[c.town].civ].era));

export function tick(S: Sim, c: City, rehearsal = false, k0 = 0) {
  const L = layout(S, c), t = S.st.towns[c.town], civ = S.st.civs[t.civ], cap = stores(S, c), n = c.b.length, sub = S.st.gov ? S.st.gov.sub : k0, key = c.town * 64 + (rehearsal ? k0 % 36 : sub), tech = (k: string) => !!civ.tech[TX[k]];
  const book = (k: string, v: number) => { c.coin += v; c.books[k] = (c.books[k] ?? 0) + v; }, made = new Array(MAKES).fill(0), used = new Array(MAKES).fill(0);
  // --- hands: each class does its own work
  const pop = [0, 0, 0, 0, 0, 0], want = [0, 0, 0, 0, 0, 0]; for (let q = 0; q < n; q++) { const b = c.b[q], T = BT[b.t]; if (b.t === BI.house) pop[b.k] += b.p; else if (T.work && b.on && b.c <= 0 && L.gate[q] >= 0) want[T.work[0]] += T.work[1]; }
  const ease = labour(S, c); for (let k = 0; k < 6; k++) want[k] *= ease;
  const have = pop.map(p => p * WORKING), staff = want.map((w, k) => (w > 0 ? clamp(have[k] / w) : 1)); c.pop = pop; c.want = want; c.have = have;
  // --- current
  let gives = 0, asks = 0; for (let q = 0; q < n; q++) { const b = c.b[q], T = BT[b.t]; if (b.c > 0 || !b.on) continue; if (T.gives) gives += T.gives * b.e; if (T.needs) asks += T.needs; if (b.t === BI.house && b.k >= 4) asks += b.p * 0.016; } const lit = gives <= 0 ? 0 : clamp(gives / Math.max(1, asks)); c.power = [gives, asks];
  // --- workshops
  const broke = c.coin < 0 ? 0.7 : 1, seats = SERVICES.map(() => 0), mk = market(S, c); let ship = 0, upkeep = 0;
  for (let q = 0; q < n; q++) {
    const b = c.b[q], T = BT[b.t]; if (b.t === BI.house) { if (b.c > 0) b.c--; continue; }
    if (b.c > 0) { b.c--; b.s = ST.BUILD; b.e = 0; if (!b.c) { c.rev++; if (T.key === 'monument' && !rehearsal) { t.wonders++; S.log('city', 4, [civ.id], t.id, `The monument of ${t.name} is finished. People come from far away to see it.`, [['Years of work', '2'], ['Residents', String(Math.round(pop.reduce((x, y) => x + y, 0)))]]); } } continue; }
    if (!b.on) { b.s = ST.OFF; b.e = 0; continue; } upkeep += T.upkeep * 1.2; if (b.t === BI.hall) { b.s = 0; b.e = 1; continue; } if (b.fire > 0) { b.s = ST.FIRE; b.e = 0; continue; }
    if (L.gate[q] < 0 && T.cat !== 'parks') { b.s = ST.ROAD; b.e = 0; continue; }
    let e = (T.work ? staff[T.work[0]] : 1) * broke, s = T.work && staff[T.work[0]] < 0.75 ? ST.HANDS : ST.OK;
    if (T.site) { e *= L.site[q] * (T.site === 'soil' ? clamp(t.weather, 0.4, 1.2) : 1); if (L.site[q] < 0.15) s = ST.SITE; }
    if (T.needs) { e *= 0.25 + 0.75 * lit; if (lit < 0.6) s = ST.POWER; }
    const ins = Object.keys(T.use), outs = Object.keys(T.make);
    if (ins.length || outs.length) {
      e *= L.haul[q]; e *= pace(S, c, T);
      for (const g of ins) { const f = c.stock[GI[g]] / (T.use[g] * Math.max(0.05, e)); if (f < 1) { e *= f; if (f < 0.8) s = ST.INPUT; } } for (const g of outs) { const room = cap - c.stock[GI[g]]; if (room < T.make[g] * e) { e = Math.min(e, Math.max(0, room / T.make[g])); if (e < 0.5) s = ST.FULL; } }
      for (const g of ins) { const i = GI[g], x = T.use[g] * e; c.stock[i] -= x; used[i] += x; } for (const g of outs) { const i = GI[g], x = T.make[g] * e; c.stock[i] += x; made[i] += x; if (S.cfg.supply && !rehearsal && T.site === 'vein') { const r = g === 'ore' ? 1 : g === 'coal' ? 2 : g === 'oil' ? 3 : 0; if (r) (c.dug ??= [0, 0, 0, 0])[r] += e; } } if (T.arms && !rehearsal) { if (T.unit === undefined) c.arms = (c.arms ?? 0) + T.arms * e; else (c.mk ??= none())[T.unit] += T.arms * e; }
    }
    if (T.service) seats[SI[T.service]] += T.cap! * Math.min(1, e * 1.25); if (T.haul) { if (!mk.routes) { s = ST.ROUTE; e = 0; } ship += T.haul * e * (T.key === 'harbour' ? 1 + 0.12 * civ.mul.sail : 1) * sqrt(sqrt(civ.mul.trade)); }
    b.e = clamp(e, 0, 1.5); b.s = s;
  }
  // --- trade
  let room = ship; const list = c.trade.map((q, g) => [q[0], g] as const).filter(q => q[0]); if (room > 0 && list.length) for (let q = 0; q < list.length; q++) { const [m, g] = list[(q + key) % list.length], lv = c.trade[g][1], P = priceOf(S, c, g); if (m === 1) { const x = Math.min(room, Math.max(0, lv - c.stock[g]), Math.max(0, cap - c.stock[g]), Math.max(0, c.coin / P.buy)); if (x > 0) { c.stock[g] += x; book('bought', -x * P.buy); c.glut[g] -= x; room -= x; } } else { const x = Math.min(room, Math.max(0, c.stock[g] - lv)); if (x > 0) { c.stock[g] -= x; book('sold', x * P.sell); c.earned += x * P.sell; c.glut[g] += x; room -= x; } } if (room <= 0.01) break; }
  for (let g = 0; g < MAKES; g++) c.glut[g] *= 0.985;
  // --- homes eat, and what they lack holds them back
  const ask = new Array(MAKES).fill(0); for (let k = 0; k < 6; k++) for (const g in TIERS[k].eat) ask[GI[g]] += pop[k] * TIERS[k].eat[g]; for (let g = 0; g < MAKES; g++) { if (ask[g] <= 0) { c.fill[g] += ((c.stock[g] > 5 ? 1 : 0) - c.fill[g]) * 0.2; continue; } const x = Math.min(ask[g], c.stock[g]); c.stock[g] -= x; used[g] += x; c.fill[g] += (x / ask[g] - c.fill[g]) * 0.2; }
  const load = SERVICES.map(() => 0); for (let k = 0; k < 6; k++) for (const v of TIERS[k].need) load[SI[v]] += pop[k]; seats[SI.power] = lit * Math.max(1, load[SI.power]); c.serve = SERVICES.map((_, k) => (load[k] > 0 ? clamp(seats[k] / load[k]) : seats[k] > 0 ? 1 : 0));
  let mood = 0, folk = 0, tax = 0; const grown = TIERS.map(T => T.tech.every(tech)), spare = have.map((h, k) => h - want[k]);
  for (let q = 0; q < n; q++) {
    const b = c.b[q]; if (b.t !== BI.house) continue; const T = TIERS[b.k]; if (b.c > 0) continue; if (L.gate[q] < 0) { b.s = ST.ROAD; b.p *= 0.9; b.m *= 0.9; continue; } b.s = b.fire > 0 ? ST.FIRE : ST.OK;
    let got = 0, all = 0, low = 1; for (const g in T.eat) { const f = c.fill[GI[g]]; got += f; all++; low = Math.min(low, f); } for (const v of T.need) { const f = L.reach[q] & (1 << SI[v]) ? c.serve[SI[v]] : 0; got += f; all++; low = Math.min(low, f); }
    const m = clamp(got / all + 0.12 * (L.value[q] - 0.4) - 0.28 * (c.tax - 1) - t.plague * 0.3, 0, 1); b.m += (m - b.m) * 0.2; const goal = T.homes * clamp(0.36 + 0.8 * b.m, 0, 1); b.p += clamp(goal - b.p, -0.06 * T.homes, 0.09 * T.homes); if (b.p < 0.5 && goal < 1) b.p = 0;
    tax += b.p * T.tax * (0.35 + 0.75 * b.m) * (0.75 + 0.6 * L.value[q]); mood += b.m * b.p; folk += b.p;
    // moving up: every need met for a while, the next class known, land good enough, and hands to spare below
    if (low > 0.9 && b.m > 0.8) b.g = Math.min(60, b.g + 1); else if (b.m < 0.42) b.g = Math.max(-60, b.g - 1); else b.g = b.g > 0 ? b.g - 1 : b.g + 1;
    if (b.k < 5 && b.g > 5 && c.grow && !b.h && grown[b.k + 1] && L.value[q] >= TIERS[b.k + 1].land && spare[b.k] > b.p * WORKING + 4 + 0.1 * want[b.k] && (q + key) % 3 === 0) { const U = TIERS[b.k + 1]; let ok = true; for (const g in U.cost) if (c.stock[GI[g]] < U.cost[g] && !rehearsal) ok = false; if (ok) { if (!rehearsal) for (const g in U.cost) c.stock[GI[g]] -= U.cost[g]; spare[b.k] -= b.p * WORKING; b.k++; b.g = 0; c.rev++; } }
    else if (b.k > 0 && b.g < -30) { b.k--; b.g = 0; b.p = Math.min(b.p, TIERS[b.k].homes); c.rev++; }
  }
  c.mood += ((folk > 0 ? mood / folk : 0.5) - c.mood) * 0.2; book('tax', tax * c.tax); book('upkeep', -upkeep); for (let g = 0; g < MAKES; g++) { c.made[g] += (made[g] - c.made[g]) * 0.12; c.used[g] += (used[g] - c.used[g]) * 0.12; c.stock[g] = clamp(c.stock[g], 0, rehearsal ? 1e9 : Math.max(cap, c.stock[g] * 0.97)); }
  if (rehearsal) return;
  fires(S, c, L, key, civ.id, t);
  while (c.goal < GOALS.length && reached(S, c, c.goal)) { const G = GOALS[c.goal++]; for (const k in G.give) if (k === 'coin') book('gifts', G.give.coin); else c.stock[GI[k]] = Math.min(cap, c.stock[GI[k]] + G.give[k]); S.log('city', c.goal > 8 ? 3 : 2, [civ.id], t.id, `${t.name} reaches a goal: ${G.text[0].toLowerCase()}${G.text.slice(1)}.`, [['Reward', Object.entries(G.give).map(([k, v]) => `${v} ${k === 'coin' ? 'coins' : CITY_GOODS[GI[k]].name.toLowerCase()}`).join(', ')]]); }
  if (c.auto && (c.auto <= 1 ? sub % 4 === 0 : --c.auto <= 1)) c.auto = steward(S, c, 400) ? 1 : 12; // rest a while when there is nothing to do
  c.coin = Math.max(c.coin, -1500);
}

/** Fire starts anywhere, spreads between neighbours, and dies where a fire watch can reach. */
function fires(S: Sim, c: City, L: Layout, key: number, civ: number, t: Settlement) {
  let lost = 0; const watch = c.b.filter(b => b.t === BI.guard && b.e > 0.3), near = (b: Bld) => watch.some(w => Math.abs(w.x - b.x) + Math.abs(w.y - b.y) < 24), dry = S.cfg.hazard * 0.00006;
  if (S.u(200, key) < dry * c.b.length) { const b = c.b[S.h(201, key) % c.b.length]; if (b && b.t !== BI.hall && !b.fire && b.c <= 0 && BT[b.t].size > 1 && !(near(b) && S.u(202, key) < 0.7)) b.fire = 1; }
  if (!c.b.some(b => b.fire > 0)) return;
  for (const b of c.b) { if (b.fire <= 0) continue; if (near(b) && S.u(203, key, b.id) < 0.45) { b.fire = 0; continue; } b.fire++; if (b.t === BI.house) b.p *= 0.85; if (b.fire > 3) rim(b.x, b.y, BT[b.t].size, i => { const q = L.occ[i], o = q >= 0 ? c.b[q] : null; if (o && o.t !== BI.hall && o.fire === 0 && o.c <= 0 && S.u(204, key, o.id) < 0.05) o.fire = 1; }); }
  const gone = c.b.filter(b => b.fire > 9); if (gone.length) { lost = gone.length; c.b = c.b.filter(b => b.fire <= 9); c.lost += lost; c.rev++; if (c.lost >= 6 || lost > 1) { S.log('city', c.lost > 10 ? 3 : 2, [civ], t.id, `Fire burns through ${t.name}. ${c.lost} buildings are gone.`, [['Fire watch', watch.length ? `${watch.length} posts, not all in reach` : 'none']]); c.lost = 0; } }
}

export function reached(S: Sim, c: City, g: number): boolean {
  const p = c.pop, all = p.reduce((a, b) => a + b, 0), up = (k: number) => p.slice(k).reduce((a, b) => a + b, 0), L = layout(S, c);
  switch (g) {
    case 0: return all >= 60; case 1: return c.made[GI.fish] >= 0.75; case 2: return c.made[GI.planks] >= 0.3; case 3: { const h = c.b.map((b, k) => [b, k] as const).filter(([b]) => b.t === BI.house && b.p > 0), m = (1 << SI.well) | (1 << SI.market); return h.length > 5 && h.filter(([, k]) => (L.reach[k] & m) === m).length >= h.length * 0.9; }
    case 4: return up(1) >= 100; case 5: return c.made[GI.bread] > 0.2; case 6: return c.made[GI.cloth] > 0.15; case 7: return c.earned >= 200; case 8: return up(2) >= 150; case 9: return c.made[GI.tools] > 0.1; case 10: return all >= 3000; case 11: return up(3) >= 300; case 12: return c.b.some(b => b.t === BI.monument && b.c <= 0); case 13: return c.made[GI.steel] > 0.2; case 14: return up(4) >= 500 && c.power[0] > 0; case 15: return p[5] >= 2000;
  }
  return false;
}

// ------------------------------------------------------------------- links with the world

/** Once a year: hand the city's achievements to the region, and remember the year. */
export function yearEnd(S: Sim, c: City) {
  const t = S.st.towns[c.town], civ = S.st.civs[t.civ], all = c.pop.reduce((a, b) => a + b, 0), size = clamp(all / (600 + 900 * civ.era)), sv = (k: string) => c.serve[SI[k]] * coverage(S, c, SI[k]), craft = c.made.reduce((a, v, g) => a + v * CITY_GOODS[g].price, 0) / Math.max(40, all * 0.22);
  // food, crafts, trade, literacy, health, mood, research: each a bounded bonus on top of what the region does alone
  c.give = [0.25 * size * clamp((c.made[GI.bread] + c.made[GI.fish] + c.made[GI.beer]) / Math.max(1, all * 0.005)), 0.45 * size * clamp(craft), 0.4 * size * clamp((c.books.sold ?? 0) / (200 + all)), 0.25 * size * sv('school'), 0.35 * size * Math.max(sv('doctor'), sv('hospital')), 24 * (c.mood - 0.55) * (0.4 + 0.6 * size), 0.2 * size * sv('university')];
  t.infra = clamp(t.infra + 0.12 * size, 0, 12 * sqrt(civ.mul.build)); if (c.b.some(b => b.t === BI.guard)) t.walls = clamp(t.walls + 0.01);
  if (c.mk && S.st.game) { const s = S.st.game.seats[civ.id], pop = t.kids + t.adults + t.elders; c.built = c.mk.map((w, k) => made(k, w * ARMED * pop)); if (s) { s.park ??= none(); for (let k = 0; k < KINDS; k++) s.park[k] += c.built[k]; } c.mk = none(); }
  if (c.arms !== undefined && S.st.game) { c.forged = Math.round(c.arms * ARMED * (t.kids + t.adults + t.elders)); c.arms = 0; const s = S.st.game.seats[civ.id]; if (s) s.arms = (s.arms ?? 0) + c.forged; }
  civ.treasury += Math.max(0, c.books.tax ?? 0) * 0.02 * Math.max(1, civ.wage);
  c.hist.push([S.st.year, Math.round(all), Math.round(c.coin), Math.round(c.books.tax ?? 0), Math.round(-(c.books.upkeep ?? 0)), Math.round((c.books.sold ?? 0) + (c.books.bought ?? 0)), +c.mood.toFixed(3)]); if (c.hist.length > 240) c.hist.shift(); c.books = {}; c.lost = 0;
  if (t.plague > 0.05) { const cure = 1 - 0.7 * Math.max(sv('doctor'), sv('hospital')); for (const b of c.b) if (b.t === BI.house) b.p *= 1 - clamp(t.plague * 0.35 * cure); }
}
export function coverage(S: Sim, c: City, k: number): number { const L = layout(S, c); let a = 0, b = 0; c.b.forEach((q, i) => { if (q.t !== BI.house) return; a += q.p; if (L.reach[i] & (1 << k)) b += q.p; }); return a > 0 ? b / a : 0; }
/** Disaster or war reaches the streets. */
export function smite(S: Sim, c: City, kind: 'quake' | 'flood' | 'sack' | 'raid', f: number) {
  const G = ground(S.planet, S.cfg.seed, S.st.towns[c.town].cell); let any = false;
  c.b = c.b.filter(b => { if (b.t === BI.hall) return true; const r = S.u(210, c.town, b.id); if (kind === 'flood') { let wet = false; for (let y = Math.max(0, b.y - 3); y < Math.min(N, b.y + 5) && !wet; y++) for (let x = Math.max(0, b.x - 3); x < Math.min(N, b.x + 5); x++) if (G.kind[at(x, y)] === 1) wet = true; if (wet && r < 0.35 * f) { any = true; return false; } return true; } if (r < (kind === 'quake' ? 0.22 : 0.1) * f) { any = true; return false; } if (r < (kind === 'quake' ? 0.3 : 0.24) * f && b.c <= 0) b.fire = 1; return true; });
  if (kind === 'sack') { c.coin = Math.min(c.coin, c.coin * 0.5); c.stock = c.stock.map(v => v * 0.6); } if (any) c.rev++; c.undo = [];
}
/** Crates moved between two governed towns, a year's worth spread over its ticks. */
export function lanes(S: Sim, g: Gov) {
  for (const l of g.lanes) { const a = g.cities.find(c => c.town === l.a), b = g.cities.find(c => c.town === l.b); if (!a || !b) continue; const port = (c: City) => c.b.some(q => BT[q.t].haul && q.e > 0.2); if (!port(a) || !port(b)) continue; const x = Math.min(l.n / TICKS, a.stock[l.g], Math.max(0, stores(S, b) - b.stock[l.g])); a.stock[l.g] -= x; b.stock[l.g] += x; }
}
export { MAKER };
