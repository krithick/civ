/** The real Earth on the engine's grid: which cells are land, how high, how wet, which rivers run and who lives there. */
import { atan, clamp, pow, sqrt } from './dmath.ts';
import { CITIES, CLIMATE, NATIONS, REALMS, RELIEF } from './earthdata.ts';

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_', VAL = new Uint8Array(128); for (let k = 0; k < 64; k++) VAL[DIGITS.charCodeAt(k)] = k;
const PI = 3.141592653589793;
/** Row and column of the one-degree box under a point of the globe. */
function box(x: number, y: number, z: number): number {
  const lat = atan(y / sqrt(Math.max(1e-12, x * x + z * z))) * 180 / PI, half = z === 0 ? (x > 0 ? 90 : -90) : atan(x / z) * 180 / PI, lon = z < 0 ? half + (x >= 0 ? 180 : -180) : half;
  return clamp(Math.floor(90 - lat), 0, 179) * 360 + clamp(Math.floor(lon + 180), 0, 359);
}
type Spot = [lat: number, lon: number];
/** Seas that must meet, though the strait between them is narrower than a cell. */
const STRAITS: [Spot, Spot][] = [[[36.2, -8.5], [36, -1.5]], [[36.5, 0], [35, 18]], [[14, 42], [11.8, 46]], [[27, 51], [24.5, 59]], [[57.4, 4.5], [55.3, 16]], [[55.3, 16], [58.8, 20.4]], [[49, -5.6], [53.5, 3]], [[54.4, -4.8], [51, -6.4]], [[4.6, 99.4], [2, 104.8]], [[-4.6, 107], [-7, 104]], [[33, 128], [36.6, 131]], [[-10.4, 140], [-10, 145]], [[-39.8, 143], [-39.6, 149]], [[40, 26 - 1.2], [38, 25]], [[21.6, -85.6], [24, -81]], [[60, -62], [60.5, -80]]];
/** Coasts that must not touch, though their nearest cells do. */
const APART: [Spot, Spot][] = [[[65, -157], [67.4, -179.6]], [[52.5, -1.2], [48.8, 2.4]], [[52.5, -1.2], [50.8, 4.6]], [[53.2, -7.6], [53.6, -1.6]], [[40, -4], [34, -6]], [[37.5, -4], [34.5, -3]], [[36, 138], [37, 127.6]], [[-7.4, 110], [2.4, 112.6]], [[-42.4, 146.6], [-37, 145]], [[12.8, 43.2 + 1.4], [9.6, 42]], [[27.8, 56.8], [23.6, 57]]];
/** Lands that must meet. */
const BRIDGES: [Spot, Spot][] = [[[10, -84.2], [6, -75]], [[17, -95], [10, -84.2]], [[30.2, 31.2], [31.2, 35]], [[41, 28.4], [40, 32]], [[37.6, 22.4], [39.6, 21.8]], [[14, 100.4], [3.8, 102]]];
/** Climate zones in order Af Am As Aw BSh BSk BWh BWk Cfa Cfb Cfc Csa Csb Csc Cwa Cwb Cwc Dfa Dfb Dfc Dfd Dsa Dsb Dsc Dsd Dwa Dwb Dwc Dwd EF ET: biome, rain, coldest and warmest yearly mean. */
const ZONES: [number, number, number, number][] = [[10, 2600, 24, 28], [10, 2200, 23, 28], [9, 1100, 22, 28], [9, 1200, 22, 28], [7, 450, 18, 28], [7, 380, 5, 16], [8, 70, 20, 30], [8, 140, 4, 18], [5, 1250, 13, 21], [5, 900, 8, 14], [6, 1100, 4, 8], [6, 620, 14, 20], [6, 800, 10, 16], [6, 800, 5, 9], [5, 1150, 16, 25], [5, 1000, 12, 19], [6, 800, 6, 10], [6, 850, 7, 12], [5, 700, 4, 9], [4, 560, -4, 3], [4, 420, -11, -5], [6, 450, 7, 12], [6, 550, 4, 9], [4, 500, -4, 3], [4, 350, -11, -5], [6, 650, 7, 13], [6, 600, 2, 8], [4, 480, -5, 2], [4, 350, -12, -6], [2, 150, -40, -16], [3, 300, -11, -4]];
export interface Lay { land: Uint8Array; elev: Float32Array; zone: Uint8Array; river: Uint8Array; realm: Uint8Array }
export const zone = (k: number) => ZONES[k - 1] ?? ZONES[5];

/** Nearest cell to a latitude and longitude. */
export function near(pos: Float64Array, n: number, lat: number, lon: number, sin: (x: number) => number, ok?: (i: number) => boolean): number { const a = lat * PI / 180, b = lon * PI / 180, c = sin(a + PI / 2), x = c * sin(b), y = sin(a), z = c * sin(b + PI / 2); let best = -1, bd = -2; for (let i = 0; i < n; i++) { const d = pos[i * 3] * x + pos[i * 3 + 1] * y + pos[i * 3 + 2] * z; if (d > bd && (!ok || ok(i))) { bd = d; best = i; } } return best; }

/** Read the map into cells. Each cell asks the boxes under its middle and halfway to its six neighbours. */
export function lay(pos: Float64Array, nbr: Int32Array, n: number, sin: (x: number) => number): Lay {
  const who = new Uint8Array(64800); for (let k = 0, at = 0; k < REALMS.length; k += 4) { const v = (VAL[REALMS.charCodeAt(k)] << 6) + VAL[REALMS.charCodeAt(k + 1)], m = (VAL[REALMS.charCodeAt(k + 2)] << 6) + VAL[REALMS.charCodeAt(k + 3)]; who.fill(v, at, at + m); at += m; }
  const share = new Float32Array(n), out: Lay = { land: new Uint8Array(n), elev: new Float32Array(n), zone: new Uint8Array(n), river: new Uint8Array(n), realm: new Uint8Array(n) };
  const high = new Float32Array(n), deep = new Float32Array(n), zs = new Float64Array(33), rs = new Float64Array(NATIONS.length + 1); for (let i = 0; i < n; i++) {
    let dry = 0, all = 0, h = 0, d = 0, z = 0, r = 0; zs.fill(0); rs.fill(0); for (let q = -1; q < 6; q++) {
      const j = q < 0 ? i : nbr[i * 6 + q]; if (j < 0) continue; const w = q < 0 ? 2 : 1, x = pos[i * 3] * 0.68 + pos[j * 3] * 0.32, y = pos[i * 3 + 1] * 0.68 + pos[j * 3 + 1] * 0.32, zz = pos[i * 3 + 2] * 0.68 + pos[j * 3 + 2] * 0.32, b = box(x, y, zz), v = VAL[RELIEF.charCodeAt(b)]; all += w;
      if (v >= 8) { dry += w; h += w * (v - 8) / 55; zs[VAL[CLIMATE.charCodeAt(b)] & 31] += w; rs[who[b]] += w; } else d += w * v;
    }
    share[i] = dry / all; out.land[i] = share[i] >= 0.47 ? 1 : 0; for (let k = 1; k < 32; k++) if (zs[k] > zs[z]) z = k; for (let k = 1; k < rs.length; k++) if (rs[k] > (r ? rs[r] : 0)) r = k;
    high[i] = clamp(pow(Math.max(0.03, h / Math.max(1, dry)), 1.21) * 1.05, 0.004, 1.1); deep[i] = dry === all ? -0.1 : [-0.85, -0.5, -0.28, -0.1][Math.round(d / (all - dry))] ?? -0.1; out.zone[i] = z || 9; out.realm[i] = r;
  }
  const at = (s: Spot, land: number) => near(pos, n, s[0], s[1], sin, i => out.land[i] === land), dist = (a: number, b: number) => (pos[a * 3] - pos[b * 3]) ** 2 + (pos[a * 3 + 1] - pos[b * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[b * 3 + 2]) ** 2;
  /** Cheapest way between two cells through their neighbourhood, by what it costs to enter each cell. */
  const route = (a: number, b: number, toll: (i: number) => number): number[] | null => { const room = dist(a, b) * 1.7 + 0.02, cost = new Map([[a, 0]]), from = new Map<number, number>(), open = [a]; while (open.length) { let k = 0; for (let q = 1; q < open.length; q++) if (cost.get(open[q])! < cost.get(open[k])!) k = q; const i = open.splice(k, 1)[0]; if (i === b) { const way = [b]; for (let c = b; from.has(c); ) way.push((c = from.get(c)!)); return way; } for (let q = 0; q < 6; q++) { const j = nbr[i * 6 + q]; if (j < 0 || dist(a, j) + dist(b, j) > room) continue; const t = toll(j), c = cost.get(i)! + t; if (t < 9 && c < (cost.get(j) ?? 1e9)) { if (!cost.has(j)) open.push(j); cost.set(j, c); from.set(j, i); } } } return null; };
  for (const [a, b] of BRIDGES) for (const i of route(at(a, 1), at(b, 1), j => 0.001 + (out.land[j] ? 0 : 1.1 - share[j])) ?? []) out.land[i] = 1;
  for (const [a, b] of STRAITS) for (const i of route(at(a, 0), at(b, 0), j => 0.001 + (out.land[j] ? 0.1 + share[j] : 0)) ?? []) out.land[i] = 0;
  for (const [a, b] of APART) for (let k = 0; k < 14; k++) { const x = at(a, 1), y = at(b, 1), way = route(x, y, j => (out.land[j] ? 0.001 : 99)); if (!way) break; let c = -1; for (const i of way) if (i !== x && i !== y && (c < 0 || share[i] < share[c])) c = i; if (c < 0) break; out.land[c] = 0; }
  for (let i = 0; i < n; i++) out.elev[i] = out.land[i] ? high[i] : deep[i];
  for (let b = 0; b < 64800; b++) if (VAL[CLIMATE.charCodeAt(b)] & 32) { const i = near(pos, n, 89.5 - Math.floor(b / 360), (b % 360) - 179.5, sin); if (out.land[i]) out.river[i] = 1; }
  return out;
}
/** Where the ores and oil are: latitude, longitude, deposit (1 copper, 2 tin, 3 iron, 4 gold, 5 coal, 6 oil, 7 salt, 8 horses, 9 spices). */
export const VEINS: [number, number, number][] = [
  [-22.5, -69, 1], [-33, -70.4, 1], [-12.5, 27.5, 1], [-11, 26, 1], [33, -110, 1], [35, 33, 1], [51, 57, 1], [47, 75, 1], [-4, 137, 1], [51, 11, 1], [30.5, 34.8, 1], [28, 103, 1], [26, 76, 1], [-14, -72, 1], [39, 40, 1], [60.5, 15.6, 1], [21, -101, 1],
  [50.4, -4.8, 2], [4.5, 101.2, 2], [-2, 106, 2], [-18.5, -66.7, 2], [24, 103, 2], [50.6, 13.6, 2], [9.8, 8.9, 2], [20, 97, 2], [40.5, -7.5, 2], [38, 68, 2], [-41.5, 145.4, 2], [36, 65, 2],
  [-22.7, 117.6, 3], [-20, -43.5, 3], [-6, -50.2, 3], [47.9, 33.4, 3], [51.5, 37.6, 3], [67.8, 20.2, 3], [47.4, -92.5, 3], [54, -67, 3], [22, 85.5, 3], [15, 76.5, 3], [41, 123, 3], [49.3, 6, 3], [43.2, -3, 3], [-27.8, 23, 3], [22.7, -12.5, 3], [8, -62.6, 3], [40, 38.4, 3], [42.9, 10.5, 3], [53, 63, 3], [35, 139, 3], [14, 38.5, 3], [30.6, 114.5, 3],
  [-26.2, 27.5, 4], [-30.8, 121.5, 4], [38.5, -120.6, 4], [64, -139, 4], [6.3, -2, 4], [12.7, -8, 4], [41.6, 64.6, 4], [59, 151, 4], [24.8, 34.2, 4], [7, -74, 4], [-7, -78.5, 4], [58, 114, 4], [13, 78.3, 4], [48.5, -81.3, 4],
  [38, -81.5, 5], [40, -88.5, 5], [44, -105.5, 5], [51.5, 7.2, 5], [50.3, 19, 5], [53.6, -1.4, 5], [48.2, 38.6, 5], [38, 112.4, 5], [39.8, 109.8, 5], [35.5, 117, 5], [23.7, 86.4, 5], [-23, 148.2, 5], [-32.5, 151, 5], [-26, 29.4, 5], [54.5, 87, 5], [50, 73, 5], [-3.6, 115.5, 5], [43.7, 142.2, 5], [9.6, -73.5, 5], [55, -115, 5], [21.2, 107, 5], [50.4, 3.4, 5],
  [25.4, 49.6, 6], [23, 49.5, 6], [29.2, 48, 6], [30.6, 47.4, 6], [35.5, 44.3, 6], [31.4, 49.4, 6], [24, 53.8, 6], [31.8, -102.5, 6], [29.8, -95.5, 6], [70, -149, 6], [57, -112, 6], [10, -71.5, 6], [8.5, -65, 6], [5.4, 6.2, 6], [28.6, 19.6, 6], [31.8, 6, 6], [61, 73, 6], [55, 52, 6], [40.6, 49.4, 6], [46.2, 53, 6], [45.6, 125, 6], [59.8, 5.6, 6], [57.2, -2.4, 6], [-9, 13.6, 6], [0.8, 101.2, 6], [18.6, -92.6, 6], [35.4, -97.6, 6], [35.4, -119.4, 6], [44.6, 26, 6], [-38.6, -68.6, 6], [-0.8, -76.6, 6], [9.4, 29.6, 6], [4.6, 114.2, 6], [38.6, 54.4, 6],
  [23, -4, 7], [21.8, 12.9, 7], [47.6, 13.2, 7], [36.8, 100, 7], [23.4, 70.6, 7], [41, -112.6, 7], [31.4, 35.6, 7], [-20.2, -67.6, 7], [14.2, 40.4, 7], [50, 20.2, 7], [38.6, 33.4, 7], [28.8, 104.8, 7],
  [48, 68, 8], [47, 105, 8], [49, 45, 8], [45, 84, 8], [47, 19.6, 8], [38.6, 58, 8], [36, -100, 8], [-34, -61, 8], [44, 115, 8], [24, 45, 8], [40, -4, 8], [33, 3, 8],
  [10, 76.4, 9], [-3.4, 128.4, 9], [7, 80.6, 9], [0.4, 114, 9], [-18, 48.6, 9], [12, 108, 9], [16.6, -93, 9], [5.6, -53, 9], [-6, 39, 9], [15, 98.6, 9], [-8, 112.4, 9], [6, 37, 9], [1, 10.6, 9],
];
/** Where the first farmers and city builders really lived, most spread out first: name, people, latitude, longitude. */
export const CRADLES: [string, string, number, number][] = [['Egypt', 'Egyptians', 29.8, 31.2], ['Sumer', 'Sumerians', 31.6, 45.8], ['Hua', 'Huaxia', 34.7, 113], ['Harappa', 'Harappans', 28.6, 70], ['Olmec', 'Olmecs', 18.2, -95.2], ['Norte Chico', 'Caral people', -10.8, -77.2], ['Hellas', 'Hellenes', 38.6, 22.6], ['Nok', 'Nok', 9.6, 7.8], ['Gaul', 'Gauls', 47.4, 2.4], ['Magadha', 'Magadhans', 25.4, 85], ['Yamato', 'Yamato', 34.8, 136], ['Hatti', 'Hittites', 40, 34.6]];
export { CITIES, NATIONS };
