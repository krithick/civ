/** Planet generation: geodesic grid, plates, climate, rivers, biomes, deposits. */
import { Rng, clamp, fbm, hash, noise, sin, sqrt, unit } from './dmath.ts';
import { VEINS, lay, near, zone } from './earth.ts';

export interface PlanetConfig {
  seed: number;
  /** Subdivision frequency. Cells = 10 f^2 + 2. */
  size: number;
  /** Share of the surface under water, 0.4 - 0.9. */
  ocean: number;
  /** Global mean offset in degrees C. */
  warmth: number;
  /** Rainfall multiplier. */
  wet: number;
  /** Mountain building multiplier. */
  relief: number;
  /** 0 - 1, breaks land into islands. */
  isles?: number;
  /** 'one': a single continent, every place on it reachable on foot. 'earth': the real Earth. Absent on older worlds. */
  land?: 'one' | 'earth';
  /** see WorldConfig. It also marks worlds whose Earth has its salt and spices in the right places. */
  supply?: true;
}

export const BIOMES = ['Deep ocean', 'Shelf sea', 'Ice', 'Tundra', 'Boreal forest', 'Temperate forest',
  'Grassland', 'Scrub', 'Desert', 'Savanna', 'Rainforest', 'Alpine'] as const;
export const B = { DEEP: 0, SHELF: 1, ICE: 2, TUNDRA: 3, BOREAL: 4, TEMPERATE: 5, GRASS: 6, SCRUB: 7, DESERT: 8, SAVANNA: 9, RAIN: 10, ALPINE: 11 };

export const DEPOSITS = ['None', 'Copper', 'Tin', 'Iron', 'Gold', 'Coal', 'Oil', 'Spices', 'Horses', 'Salt'] as const;
export const D = { NONE: 0, COPPER: 1, TIN: 2, IRON: 3, GOLD: 4, COAL: 5, OIL: 6, SPICE: 7, HORSE: 8, SALT: 9 };

export interface Planet {
  n: number; size: number;
  pos: Float64Array;      // n * 3
  nbr: Int32Array;        // n * 6, -1 where a cell is a pentagon
  tri: Int32Array;        // triangles of the grid, 3 per face
  elev: Float32Array;     // land 0..1, sea -1..0
  land: Uint8Array;
  temp: Float32Array;     // mean annual, C
  rain: Float32Array;     // mm per year
  biome: Uint8Array;
  river: Float32Array;    // discharge, 0 when negligible
  down: Int32Array;       // downstream cell, -1 at the sea
  fert: Float32Array;     // 0..1.4, crop suitability
  wood: Float32Array;     // potential tree cover
  dep: Uint8Array;        // starting deposit
  stress: Float32Array;   // plate boundary activity, 0..1
  coast: Uint8Array;      // land touching sea
}

function grid(f: number) {
  const t = (1 + sqrt(5)) / 2;
  const V: number[][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const ids = new Map<string, number>(), P: number[] = [], T: number[] = [];
  const put = (x: number, y: number, z: number) => {
    const m = 1 / sqrt(x * x + y * y + z * z); x *= m; y *= m; z *= m;
    const k = Math.round(x * 1e5) + ',' + Math.round(y * 1e5) + ',' + Math.round(z * 1e5);
    let i = ids.get(k);
    if (i === undefined) { i = P.length / 3; ids.set(k, i); P.push(x, y, z); }
    return i;
  };
  for (const [a, b, c] of F) {
    const row: number[][] = [];
    for (let i = 0; i <= f; i++) {
      row.push([]);
      for (let j = 0; j <= f - i; j++) {
        const k = f - i - j, A = V[a], Bv = V[b], C = V[c];
        row[i].push(put((A[0] * k + Bv[0] * i + C[0] * j) / f, (A[1] * k + Bv[1] * i + C[1] * j) / f, (A[2] * k + Bv[2] * i + C[2] * j) / f));
      }
    }
    for (let i = 0; i < f; i++) for (let j = 0; j < f - i; j++) {
      T.push(row[i][j], row[i + 1][j], row[i][j + 1]);
      if (j < f - i - 1) T.push(row[i + 1][j], row[i + 1][j + 1], row[i][j + 1]);
    }
  }
  const n = P.length / 3, nbr = new Int32Array(n * 6).fill(-1), cnt = new Uint8Array(n);
  const link = (a: number, b: number) => {
    for (let q = 0; q < cnt[a]; q++) if (nbr[a * 6 + q] === b) return;
    nbr[a * 6 + cnt[a]++] = b;
  };
  for (let i = 0; i < T.length; i += 3) {
    const [a, b, c] = [T[i], T[i + 1], T[i + 2]];
    link(a, b); link(b, a); link(b, c); link(c, b); link(a, c); link(c, a);
  }
  return { n, pos: Float64Array.from(P), nbr, tri: Int32Array.from(T) };
}

/** Binary heap of cells ordered by key then index, so ties never depend on insertion. */
class Heap {
  k: number[] = []; v: number[] = [];
  get size() { return this.v.length; }
  less(i: number, j: number) { return this.k[i] < this.k[j] || (this.k[i] === this.k[j] && this.v[i] < this.v[j]); }
  swap(i: number, j: number) { const a = this.k[i], b = this.v[i]; this.k[i] = this.k[j]; this.v[i] = this.v[j]; this.k[j] = a; this.v[j] = b; }
  push(key: number, val: number) {
    let i = this.v.length; this.k.push(key); this.v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (!this.less(i, p)) break; this.swap(i, p); i = p; }
  }
  /** Key of the entry `pop` returned last. */
  last = 0;
  pop(): number {
    const out = this.v[0], l = this.v.length - 1;
    this.last = this.k[0]; this.swap(0, l); this.k.pop(); this.v.pop();
    let i = 0;
    for (;;) {
      let m = i; const a = 2 * i + 1, b = a + 1;
      if (a < l && this.less(a, m)) m = a;
      if (b < l && this.less(b, m)) m = b;
      if (m === i) break; this.swap(i, m); i = m;
    }
    return out;
  }
}
export { Heap };

export function buildPlanet(cfg: PlanetConfig): Planet {
  const g = grid(cfg.size), { n, pos, nbr } = g, seed = cfg.seed, R = new Rng(seed ^ 0x51ab);
  const smooth = (a: Float32Array, times: number) => {
    for (let t = 0; t < times; t++) {
      const b = a.slice();
      for (let i = 0; i < n; i++) {
        let s = b[i] * 2, c = 2;
        for (let q = 0; q < 6; q++) { const j = nbr[i * 6 + q]; if (j >= 0) { s += b[j]; c++; } }
        a[i] = s / c;
      }
    }
  };
  const step = cfg.size / 32; // keeps feature width constant across grid sizes

  // --- plates
  const np = 11 + R.int(8), plates: { c: number[]; w: number[]; v: number; cont: boolean; big: number }[] = [];
  for (let p = 0; p < np; p++) plates.push({ c: R.dir(), w: R.dir(), v: R.range(0.3, 1), cont: R.next() < 0.52, big: R.range(0.75, 1.25) });
  const plate = new Int16Array(n), base = new Float32Array(n), up = new Float32Array(n), stress = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], k = 0.55;
    const wx = x + k * fbm(seed + 11, x * 1.8, y * 1.8, z * 1.8, 4), wy = y + k * fbm(seed + 12, x * 1.8, y * 1.8, z * 1.8, 4), wz = z + k * fbm(seed + 13, x * 1.8, y * 1.8, z * 1.8, 4);
    let best = -1, bd = 1e9;
    for (let p = 0; p < np; p++) {
      const c = plates[p].c, d = ((wx - c[0]) ** 2 + (wy - c[1]) ** 2 + (wz - c[2]) ** 2) * plates[p].big;
      if (d < bd) { bd = d; best = p; }
    }
    plate[i] = best; base[i] = plates[best].cont ? 0.42 : -0.5;
  }
  const vel = (p: number, i: number) => {
    const { w, v } = plates[p], x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    return [(w[1] * z - w[2] * y) * v, (w[2] * x - w[0] * z) * v, (w[0] * y - w[1] * x) * v];
  };
  for (let i = 0; i < n; i++) for (let q = 0; q < 6; q++) {
    const j = nbr[i * 6 + q]; if (j < 0 || plate[i] === plate[j]) continue;
    const a = vel(plate[i], i), b = vel(plate[j], i);
    let dx = pos[j * 3] - pos[i * 3], dy = pos[j * 3 + 1] - pos[i * 3 + 1], dz = pos[j * 3 + 2] - pos[i * 3 + 2];
    const m = 1 / sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m;
    const conv = (a[0] - b[0]) * dx + (a[1] - b[1]) * dy + (a[2] - b[2]) * dz;
    const ci = plates[plate[i]].cont, cj = plates[plate[j]].cont;
    up[i] += conv > 0 ? conv * (ci && cj ? 0.75 : ci ? 0.62 : cj ? -0.12 : 0.34) : conv * 0.18;
    stress[i] = Math.max(stress[i], Math.abs(conv));
  }
  smooth(base, Math.round(5 * step)); smooth(up, Math.round(2 * step)); smooth(stress, Math.round(2 * step));

  // --- elevation
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const ridge = 1 - Math.abs(noise(seed + 31, x * 5, y * 5, z * 5)) * 1.6;
    raw[i] = base[i] + up[i] * cfg.relief * (0.8 + 0.5 * ridge) + 0.85 * fbm(seed + 21, x * 1.7, y * 1.7, z * 1.7, 6) + 0.22 * fbm(seed + 22, x * 6, y * 6, z * 6, 3);
  }
  if (cfg.isles) for (let i = 0; i < n; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], cut = Math.abs(noise(seed + 91, x * 2.6, y * 2.6, z * 2.6)), bump = 1.5 * fbm(seed + 92, x * 3.4, y * 3.4, z * 3.4, 4); raw[i] = raw[i] * (1 - 0.72 * cfg.isles) + cfg.isles * (0.62 * bump - 0.5 * clamp(0.16 - cut, 0, 0.16) * 6) - cfg.isles * 0.5 * clamp(y * y * 2.4 - 1.1, 0, 1); }
  const dry = clamp(cfg.ocean, 0.3, 0.92); let level = 0;
  if (cfg.land === 'one') {
    // gather the land on one side of the globe, off the poles, and let the usual plates and noise shape it
    const c = new Rng(seed ^ 0x2f6b).dir(); c[1] *= 0.35; const m = 1 / sqrt(c[0] ** 2 + c[1] ** 2 + c[2] ** 2);
    for (let i = 0; i < n; i++) { const y = pos[i * 3 + 1]; raw[i] += 0.8 * (pos[i * 3] * c[0] + y * c[1] + pos[i * 3 + 2] * c[2]) * m - 0.5 * clamp(y * y * 2.4 - 1.2, 0, 1); }
    // then keep only the largest piece. Lower water joins more of the land, so search for the level that leaves the largest
    // piece closest to the share of the globe that was asked for
    const order = Float32Array.from(raw).sort(), part = new Int32Array(n), largest = (line: number): [number, number] => {
      part.fill(-1); let best = -1, most = 0; for (let i = 0; i < n; i++) { if (raw[i] <= line || part[i] >= 0) continue; const Q = [i]; part[i] = i; for (let k = 0; k < Q.length; k++) for (let q = 0; q < 6; q++) { const j = nbr[Q[k] * 6 + q]; if (j >= 0 && part[j] < 0 && raw[j] > line) { part[j] = i; Q.push(j); } } if (Q.length > most) { most = Q.length; best = i; } } return [best, most / n];
    };
    let lo = Math.max(0.05, dry - 0.3), hi = dry, off = 9; for (let pass = 0; pass < 10; pass++) { const mid = pass ? (lo + hi) / 2 : dry, line = order[Math.floor(n * mid)], miss = largest(line)[1] - (1 - dry); if (Math.abs(miss) < off) { off = Math.abs(miss); level = line; } if (Math.abs(miss) < 0.003) break; if (miss < 0) hi = mid; else lo = mid; }
    const [keep] = largest(level); for (let i = 0; i < n; i++) if (part[i] >= 0 && part[i] !== keep) raw[i] = level - 0.03 - 0.25 * (raw[i] - level);
  }
  const sorted = Float32Array.from(raw).sort(), sea = cfg.land === 'one' ? level : sorted[Math.floor(n * dry)];
  const top = sorted[Math.floor(n * 0.996)] - sea, deep = sea - sorted[Math.floor(n * 0.01)];
  const elev = new Float32Array(n), land = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const h = raw[i] - sea;
    land[i] = h > 0 ? 1 : 0;
    elev[i] = h > 0 ? clamp((h / top) ** 2 * 0.65 + (h / top) * 0.35, 0.004, 1.1) : clamp(h / deep, -1, -0.02);
  }
  const real = cfg.land === 'earth' ? lay(pos, nbr, n, sin) : null, route = real ? new Float32Array(n) : elev; if (real) for (let i = 0; i < n; i++) { land[i] = real.land[i]; elev[i] = real.elev[i]; stress[i] = clamp(elev[i] * 1.5); route[i] = !land[i] ? elev[i] : real.river[i] ? 0.001 + elev[i] * 0.03 : 0.1 + elev[i]; }
  const coast = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (land[i]) for (let q = 0; q < 6; q++) { const j = nbr[i * 6 + q]; if (j >= 0 && !land[j]) coast[i] = 1; }

  // --- temperature and moisture carried by banded winds
  const temp = new Float32Array(n), upwind: number[][] = [];
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], s = Math.abs(y);
    temp[i] = 28.5 - 31 * s * s - 11 * s * s * s * s + cfg.warmth - (land[i] ? elev[i] * 30 : 0) + 3 * fbm(seed + 41, x * 2, y * 2, z * 2, 3);
    const el = 1 / Math.max(1e-6, sqrt(x * x + z * z)), ex = z * el, ez = -x * el;             // unit east
    const nx = -x * y * el, ny = sqrt(Math.max(0, 1 - y * y)), nz = -z * y * el;               // unit north
    const zonal = s < 0.5 ? -1 : s < 0.87 ? 1 : -0.8, merid = (s < 0.5 ? -0.45 : s < 0.87 ? 0.4 : -0.4) * (y < 0 ? -1 : 1);
    const W = [ex * zonal + nx * merid, ny * merid, ez * zonal + nz * merid], w: number[] = [];
    let sum = 0;
    for (let q = 0; q < 6; q++) {
      const j = nbr[i * 6 + q]; if (j < 0) { w.push(0); continue; }
      const d = Math.max(0, (x - pos[j * 3]) * W[0] + (y - pos[j * 3 + 1]) * W[1] + (z - pos[j * 3 + 2]) * W[2]);
      w.push(d); sum += d;
    }
    upwind.push(w.map(v => (sum > 0 ? v / sum : 0)));
  }
  let m = new Float32Array(n).fill(0.4); const fall = new Float32Array(n);
  for (let it = 0; it < Math.round(46 * step); it++) {
    const nm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let inflow = 0, hUp = 0;
      for (let q = 0; q < 6; q++) { const w = upwind[i][q]; if (w > 0) { const j = nbr[i * 6 + q]; inflow += w * m[j]; hUp += w * Math.max(0, elev[j]); } }
      const warm = clamp((temp[i] + 12) / 40, 0.04, 1), y = Math.abs(pos[i * 3 + 1]);
      const lift = land[i] ? Math.max(0, elev[i] - hUp) * 2.6 : 0;
      const belt = y < 0.2 ? 0.11 : y > 0.34 && y < 0.56 ? -0.028 : y > 0.7 && y < 0.9 ? 0.03 : 0;  // equatorial rain, subtropical dry, storm track
      const p = inflow * clamp((land[i] ? 0.075 : 0.05) + belt + lift, 0.012, 0.85) / step;
      fall[i] = p;
      nm[i] = inflow - p + (land[i] ? p * 0.45 : 0.11 * warm * (1.15 - inflow) / step);
    }
    m = nm;
  }
  smooth(fall, 1);
  const rain = new Float32Array(n);
  for (let i = 0; i < n; i++) rain[i] = clamp(fall[i] * step * 19500 * cfg.wet * (1 + 0.35 * fbm(seed + 42, pos[i * 3] * 3, pos[i * 3 + 1] * 3, pos[i * 3 + 2] * 3, 3)), 8, 4200);

  if (real) for (let i = 0; i < n; i++) if (land[i]) { const [, wet, cold, hot] = zone(real.zone[i]); rain[i] = wet * cfg.wet * (0.9 + 0.2 * unit(seed, 10, i)); temp[i] = clamp(temp[i], cold + cfg.warmth, hot + cfg.warmth); }

  // --- rivers: priority flood guarantees every cell drains to the sea
  const down = new Int32Array(n).fill(-1), river = new Float32Array(n), order: number[] = [], seen = new Uint8Array(n), H = new Heap();
  for (let i = 0; i < n; i++) if (!land[i]) { seen[i] = 1; for (let q = 0; q < 6; q++) { const j = nbr[i * 6 + q]; if (j >= 0 && land[j]) { H.push(route[i], i); break; } } }
  while (H.size) {
    const i = H.pop(), h = H.last; if (land[i]) order.push(i);
    for (let q = 0; q < 6; q++) { const j = nbr[i * 6 + q]; if (j < 0 || seen[j]) continue; seen[j] = 1; down[j] = i; H.push(Math.max(h + 1e-5, route[j]), j); }
  }
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k]; river[i] += Math.max(0, rain[i] - 220 - Math.max(0, temp[i]) * 12) / 1000 / (step * step);
    if (down[i] >= 0 && land[down[i]]) river[down[i]] += river[i];
  }
  if (real) for (let i = 0; i < n; i++) river[i] = real.river[i] ? Math.max(6, river[i]) : river[i] < 12 ? 0 : river[i];
  for (let i = 0; i < n; i++) if (river[i] < 2.4) river[i] = 0;

  // --- biomes, soils, deposits
  const biome = new Uint8Array(n), fert = new Float32Array(n), wood = new Float32Array(n), dep = new Uint8Array(n);
  const suit: Record<number, number> = { [B.ICE]: 0, [B.TUNDRA]: 0.03, [B.BOREAL]: 0.17, [B.TEMPERATE]: 0.72, [B.GRASS]: 0.78, [B.SCRUB]: 0.42, [B.DESERT]: 0.03, [B.SAVANNA]: 0.5, [B.RAIN]: 0.36, [B.ALPINE]: 0.05 };
  const tree: Record<number, number> = { [B.BOREAL]: 0.8, [B.TEMPERATE]: 0.92, [B.GRASS]: 0.12, [B.SCRUB]: 0.22, [B.SAVANNA]: 0.3, [B.RAIN]: 1, [B.TUNDRA]: 0.05, [B.ALPINE]: 0.12 };
  for (let i = 0; i < n; i++) {
    const T = temp[i], P = rain[i];
    if (!land[i]) { biome[i] = elev[i] > -0.22 ? B.SHELF : B.DEEP; if (T < -12) biome[i] = B.ICE; continue; }
    const dry = P / (T > 0 ? 180 + T * 34 : 180); // near 1 = balanced water budget
    let b: number;
    if (T < -13) b = B.ICE; else if (elev[i] > 0.62) b = B.ALPINE; else if (T < -4) b = B.TUNDRA;
    else if (dry < 0.34) b = B.DESERT; else if (T < 4.5) b = dry > 0.8 ? B.BOREAL : B.TUNDRA;
    else if (T < 19) b = dry < 0.62 ? B.SCRUB : dry < 1.12 ? B.GRASS : B.TEMPERATE;
    else b = dry < 0.6 ? B.SCRUB : dry < 1.35 ? B.SAVANNA : dry < 1.75 ? B.TEMPERATE : B.RAIN;
    if (real && b !== B.ALPINE) b = zone(real.zone[i])[0];
    biome[i] = b;
    const slope = clamp(1 - elev[i] * 1.1, 0.12, 1), flood = river[i] > 0 && T > 2 ? clamp(0.24 + river[i] / 70, 0, 0.72) : 0;
    fert[i] = clamp((suit[b] * (0.82 + 0.36 * unit(seed, 7, i)) + flood) * slope + (stress[i] > 0.5 && T > 6 && dry > 0.6 ? 0.1 : 0), 0, 1.4);
    wood[i] = clamp((tree[b] ?? 0) * (0.85 + 0.3 * unit(seed, 8, i)), 0, 1);
    // Geology: metals follow mountain belts, coal and oil follow old basins, spices the wet tropics.
    if (real) continue;
    const r = unit(seed, 9, i), x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], old = noise(seed + 51, x * 3, y * 3, z * 3), belt = clamp(stress[i] * 1.6 + elev[i] * 0.8);
    const tin = noise(seed + 52, x * 2.2, y * 2.2, z * 2.2) > 0.12;
    if (r < 0.055 * belt + 0.006) dep[i] = D.COPPER; else if (r < 0.1 * belt + 0.009 && tin) dep[i] = D.TIN;
    else if (r > 0.94 - 0.03 * belt) dep[i] = D.IRON; else if (r > 0.915 - 0.03 * belt) dep[i] = belt > 0.35 ? D.GOLD : D.SALT;
    else if (old > 0.18 && r > 0.8) dep[i] = D.COAL; else if (old < -0.3 && r > 0.78) dep[i] = D.OIL;
    else if ((b === B.RAIN || b === B.SAVANNA) && r > 0.7 && r < 0.76) dep[i] = D.SPICE;
    else if ((b === B.GRASS || b === B.SCRUB) && r > 0.5 && r < 0.6 && noise(seed + 53, x * 1.5, y * 1.5, z * 1.5) > 0) dep[i] = D.HORSE;
  }
  if (real) for (const [a, b, d] of VEINS) { const i = near(pos, n, a, b, sin, j => !!land[j] && !dep[j]); if (i >= 0) dep[i] = !cfg.supply && (d === D.SPICE || d === D.SALT) ? 16 - d : d; } // the first maps of Earth had salt and spices swapped, and their worlds must replay
  for (let i = 0; i < n; i++) stress[i] = clamp(stress[i]);
  return { n, size: cfg.size, pos, nbr, tri: g.tri, elev, land, temp, rain, biome, river, down, fert, wood, dep, stress, coast };
}

export const cellName = (seed: number, i: number) => hash(seed, 77, i);
