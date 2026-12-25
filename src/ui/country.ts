/**
 * The world around a governed town. The street map covers one cell of the planet; this draws the cells beyond it, on the
 * same ground and at the same scale: coast, rivers, hills and forest, the roads and sea lanes of the simulation, the
 * neighbours who live there and the armies that pass. Everything is read from the world. Nothing here is invented state.
 */
import * as THREE from 'three';
import type { Planet } from '../engine/planet.ts';
import type { Ground, Layout } from '../engine/city.ts';
import type { Civ, Settlement } from '../engine/state.ts';
import type { Force } from '../engine/game.ts';
import { BI, BT, N } from '../engine/citydata.ts';
import { hash, noise, unit } from '../engine/dmath.ts';
import type { CityView, View } from './worker.ts';
import { HUES, cone, cyl, piece, solid, tokens } from './globe.ts';
import { U, UNITS, roll } from '../engine/units.ts';
import { model } from './models.ts';

/** Ground colours by biome: two tones that alternate over the tiles. */
export const LAND: Record<number, [string, string]> = { 2: ['#dfe3e0', '#cfd4d2'], 3: ['#a9a98d', '#b7b39a'], 4: ['#7f9f68', '#8eab72'], 5: ['#8fb35d', '#9dbd68'], 6: ['#a9ba62', '#b8c670'], 7: ['#c2b56e', '#cfc07a'], 8: ['#e3c88b', '#ecd49b'], 9: ['#c3b45c', '#d0bf68'], 10: ['#6fa551', '#7eb25d'], 11: ['#a9a08c', '#b8ae9a'] };
/** Something worth a label: a town or a force. */
export interface Mark { id: string; kind: 'town' | 'force'; ref: number; p: THREE.Vector3; title: string; note: string; color: string; war: boolean; size: number }
/** A neighbouring town as seen from here. */
export interface Neighbour { id: number; x: number; z: number; d: number; way: string }

type P2 = [number, number];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), cl = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x), ease = (x: number) => { const t = cl(x); return t * t * (3 - 2 * t); }, col = new THREE.Color();
/**
 * The town itself is at full scale: one cell is as wide as the street map. Beyond it the country is drawn closer together,
 * so that neighbours a few days away are in sight. Directions and order stay true.
 */
const SPAN = N, MID = N / 2, SEA = -0.16, NEARER = 0.46, REACH = 1.5 * SPAN * NEARER, squeeze = (d: number) => (d < MID ? d : MID + (d - MID) * NEARER);
/** Grid lines along one axis: every tile inside the town, wider and wider steps outside. */
const LINES = (() => { const out: number[] = []; let x = N; for (const [step, n] of [[1, 14], [1.5, 14], [2.5, 20], [4, 30], [6, 20], [10, 10]]) for (let k = 0; k < n; k++) out.push((x += step)); return Float32Array.from([...out.map(v => N - v).reverse(), ...Array.from({ length: N + 1 }, (_, k) => k), ...out]); })(), M = LINES.length, LOW = LINES.indexOf(0), RIM = LINES[M - 1] - N;
const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

interface Mover { p: THREE.Vector3[]; at: number[]; long: number; ship: boolean; hue: string; o: number; n: number }

const track = new THREE.Color('#a9a864');
export class Country {
  group = new THREE.Group(); marks: Mark[] = []; near: Neighbour[] = [];
  private p!: Planet; private cell = -1; private seed = 0; private s = 0; private K = 1; private spot = new Map<number, P2>(); /** which civilization holds each cell in sight, -1 for none */ private realm = new Map<number, number>(); private bins = new Map<number, number[]>(); private F = new Float32Array(M * M); private who = new Int32Array(M * M); private tone = new Float32Array(M * M * 3); private wet = new Uint8Array(M * M); private H!: Float32Array; private G!: Ground; private L!: Layout; private cv!: CityView; private lift: (x: number, z: number) => number = () => 0;
  private ground: THREE.Mesh | null = null; private fixed = new THREE.Group(); private lived = new THREE.Group(); private kit = new Map<string, THREE.BufferGeometry>(); private mat = new THREE.MeshLambertMaterial({ vertexColors: true }); private flat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  private landKey = ''; private lifeKey = ''; /** where neighbours have built: the ground there is level */ private flats: P2[] = []; private homes = new Set<number>(); private movers: Mover[] = []; private carts: THREE.InstancedMesh; private ships: THREE.InstancedMesh; private men: THREE.InstancedMesh; private banners: THREE.InstancedMesh; private fleet: THREE.InstancedMesh; private kinds: THREE.InstancedMesh[]; private hosts: { f: Force; to: THREE.Vector3; at: THREE.Vector3; turn: number; hue: string; sea: boolean }[] = []; private gates = new Map<number, P2[]>(); private ports = new Map<number, P2[]>();

  constructor() {
    const T = tokens(), cloth = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), own = (g: THREE.BufferGeometry, n: number) => { const m = new THREE.InstancedMesh(g, g === T.ship || g === T.banner ? cloth : this.mat, n); m.count = 0; m.frustumCulled = false; m.setColorAt(0, col.set('#fff')); return m; };
    this.carts = own(model('cart', 0, 0, 0, HUES[0]), 220); this.ships = own(T.ship, 90); this.fleet = own(T.ship, 160); this.men = own(model('walker', 0, 0, 0, HUES[0]), 1400); this.banners = own(T.banner, 120);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4 * RIM, 4 * RIM).rotateX(-Math.PI / 2).translate(MID, SEA, MID), new THREE.MeshPhongMaterial({ color: '#3fb3ac', transparent: true, opacity: 0.66, shininess: 90, specular: '#fff2d0', depthWrite: false })); sea.receiveShadow = true;
    this.kinds = UNITS.map(q => own(piece(q.key), 240)); this.group.add(...this.kinds);
    this.group.add(sea, this.fixed, this.lived, this.carts, this.ships, this.men, this.banners, this.fleet);
  }

  /** Take in the world as it stands. Rebuilds only what changed. */
  show(p: Planet, seed: number, cv: CityView, v: View, G: Ground, H: Float32Array, L: Layout, lift: (x: number, z: number) => number) {
    Object.assign(this, { p, seed, cv, G, H, L, lift }); if (this.cell !== cv.town.cell || !this.landKey.startsWith(`${seed}:${p.n}:`)) { this.cell = cv.town.cell; this.s = hash(seed, 700, this.cell); this.chart(); this.landKey = this.lifeKey = ''; }
    const here = v.towns.filter(t => t.id !== cv.town.id && this.spot.has(t.cell)), land = `${seed}:${p.n}:${this.cell}:${here.map(t => t.cell).join()}`; if (land !== this.landKey) { this.landKey = land; this.flats = here.map(t => this.spot.get(t.cell)!); this.homes = new Set(here.map(t => t.cell)); this.lay(v); this.lifeKey = ''; }
    this.realm.clear(); const lord = new Map(v.towns.map(t => [t.id, t.civ])); let o = 7; for (const c of this.spot.keys()) { const k = lord.get(v.owner[c]) ?? -1; this.realm.set(c, k); o = (Math.imul(o, 31) + k + 2) | 0; } const life = `${o}:${cv.city.rev}:${cv.civ.era}:${here.map(t => `${t.id}.${t.civ}.${Math.round(Math.sqrt(folk(t)) / 14)}.${v.civs[t.civ].era}`).join()}:${v.routes.map(r => `${r.a}-${r.b}`).join()}:${(cv.near ?? []).map(c => `${c.id}.${c.rev}`).join()}`;
    if (life !== this.lifeKey) { this.lifeKey = life; this.settle(v, here); } this.label(v, here); this.muster(cv.forces ?? [], v);
  }
  /** Where a cell lies on this map, in tiles. */
  where(cell: number): P2 | null { return this.spot.get(cell) ?? null; }
  /** The town or force nearest to a place, if one is close. */
  at(x: number, z: number): Mark | null { let b: Mark | null = null, d = 17; for (const m of this.marks) { const q = Math.hypot(m.p.x - x, m.p.z - z) + (m.kind === 'force' ? 5 : 0); if (q < d) { d = q; b = m; } } return b; }

  // --------------------------------------------------------------- the lie of the land
  /** Lay the planet's cells flat around the town, with north at the top like the street map. */
  private chart() {
    const p = this.p, P = p.pos, c = this.cell, x0 = P[c * 3], y0 = P[c * 3 + 1], z0 = P[c * 3 + 2], l = 1 / Math.max(1e-6, Math.hypot(x0, z0)), ex = z0 * l, ez = -x0 * l, nx = -x0 * y0 * l, ny = Math.sqrt(Math.max(0, 1 - y0 * y0)), nz = -z0 * y0 * l, far = (j: number) => Math.acos(Math.min(1, P[j * 3] * x0 + P[j * 3 + 1] * y0 + P[j * 3 + 2] * z0));
    let a = 0, k = 0; for (let q = 0; q < 6; q++) { const j = p.nbr[c * 6 + q]; if (j >= 0) { a += far(j); k++; } } this.K = SPAN / (a / k); this.spot.clear(); this.bins.clear();
    const put = (j: number): P2 => { const t = squeeze(far(j) * this.K), e = P[j * 3] * ex + P[j * 3 + 2] * ez, n = P[j * 3] * nx + P[j * 3 + 1] * ny + P[j * 3 + 2] * nz, m = Math.hypot(e, n) || 1; return [MID + (t * e) / m, MID - (t * n) / m]; };
    const Q = [c]; this.spot.set(c, [MID, MID]); for (let q = 0; q < Q.length; q++) for (let r = 0; r < 6; r++) { const j = p.nbr[Q[q] * 6 + r]; if (j < 0 || this.spot.has(j)) continue; const at = put(j); if (Math.hypot(at[0] - MID, at[1] - MID) > RIM * 1.42 + REACH) continue; this.spot.set(j, at); Q.push(j); }
    for (const [j, [x, z]] of this.spot) { const b = this.bin(x, z), l2 = this.bins.get(b); if (l2) l2.push(j); else this.bins.set(b, [j]); }
  }
  private bin(x: number, z: number) { return Math.floor(x / REACH + 40) * 100 + Math.floor(z / REACH + 40); }
  private q = { land: 0, high: 0, r: 0, g: 0, b: 0, cell: -1 };
  /** Blend the cells around a place. */
  private probe(x: number, z: number) {
    const p = this.p, q = this.q, b = this.bin(x, z); let sw = 0, sc = 0, best = 1e9; q.land = q.high = q.r = q.g = q.b = 0; for (let a = -100; a <= 100; a += 100) for (let e = -1; e <= 1; e++) for (const j of this.bins.get(b + a + e) ?? []) { const [cx, cz] = this.spot.get(j)!, d = Math.hypot(cx - x, cz - z); if (d < best) { best = d; q.cell = j; } if (d >= REACH) continue; const w = (1 - d / REACH) ** 2; sw += w; if (!p.land[j]) continue; q.land += w; q.high += w * p.elev[j]; const k = w * w * w, c = this.tint(p.biome[j]); sc += k; q.r += k * c.r; q.g += k * c.g; q.b += k * c.b; }
    if (sw > 0) { q.land /= sw; q.high /= sw; } if (sc > 0) { q.r /= sc; q.g /= sc; q.b /= sc; } else { const c = this.tint(8); q.r = c.r; q.g = c.g; q.b = c.b; }
  }
  private tints = new Map<number, THREE.Color>();
  private tint(b: number) { let c = this.tints.get(b); if (!c) { const [x, y] = LAND[b] ?? LAND[6]; c = new THREE.Color(x).lerp(new THREE.Color(y), 0.5); this.tints.set(b, c); } return c; }
  /** Height by the planet alone. Call after `probe`. */
  private rise(x: number, z: number) {
    const q = this.q, s = this.s, l = q.land - 0.5 + 0.15 * noise(s + 31, x / 26, z / 26, 0.5) + 0.05 * noise(s + 32, x / 8, z / 8, 0.5); if (l < 0) return SEA - Math.min(0.95, 0.05 - l * 6);
    const ridge = 1 - Math.min(1, Math.abs(noise(s + 33, x / 34, z / 34, 0.5)) * 2.2), h = SEA + Math.min(0.22, l * 3) + Math.max(0, q.high - 0.05) * 25 * (0.25 + 0.95 * ridge * ridge) * ease(l * 5) + 0.1 * noise(s + 34, x / 11, z / 11, 0.5); let calm = 1; for (const [a, b] of this.flats) calm = Math.min(calm, ease((Math.hypot(a - x, b - z) - 15) / 28)); return calm < 1 ? Math.min(h, 0.05) * (1 - calm) + h * calm : h;
  }
  private edge(x: number, z: number) { const X = Math.max(0, Math.min(N, x)), Z = Math.max(0, Math.min(N, z)), i = Math.min(N - 1, Math.floor(X)), k = Math.min(N - 1, Math.floor(Z)), u = X - i, w = Z - k, H = this.H, a = k * (N + 1) + i; return (H[a] * (1 - u) + H[a + 1] * u) * (1 - w) + (H[a + N + 1] * (1 - u) + H[a + N + 2] * u) * w; }
  /** Raise the land. It starts from the very edge of the street map, so there is no seam. */
  private lay(v: View) {
    const { F, tone, who, wet, s, p } = this, c = this.tint(p.biome[this.cell]), sand = new THREE.Color('#e6cf9c'), rock = new THREE.Color('#a4988f'), snow = new THREE.Color('#eee6df'), bed = new THREE.Color('#1f7f84'), deep = new THREE.Color('#125f6b'), k = new THREE.Color(), cold = p.temp[this.cell];
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = LINES[i], z = LINES[j], n = j * M + i, ax = Math.max(0, Math.min(N, x)), az = Math.max(0, Math.min(N, z)), d = Math.hypot(x - ax, z - az); if (d === 0 && x > 0 && z > 0 && x < N && z < N) { F[n] = 0; continue; }
      this.probe(x, z); const q = this.q, w = ease(d / 26), bend = noise(s + 35, x / 7, z / 7, 0.5) * Math.min(d * 0.6, 6), near = d < 26 ? this.edge(ax === x ? ax + bend : ax, az === z ? az + bend : az) : 0, h = (F[n] = near * (1 - w) + this.rise(x, z) * w), grain = unit(s, i, j) - 0.5; who[n] = q.cell; wet[n] = h < SEA ? 1 : 0;
      if (h < SEA) k.copy(bed).lerp(deep, cl((SEA - h) * 1.4)); else { k.setRGB(q.r, q.g, q.b).lerp(c, (1 - w) * 0.9).offsetHSL(0, 0, grain * 0.03); if (h < SEA + 0.12) k.lerp(sand, 0.75 * (1 - ease((h - SEA - 0.05) / 0.07))); k.lerp(rock, 0.85 * ease((h - 2.6) / 4)); k.lerp(snow, 0.9 * ease((h - (cold > 18 ? 11 : 7)) / 3)); }
      tone[n * 3] = k.r; tone[n * 3 + 1] = k.g; tone[n * 3 + 2] = k.b;
    }
    const I: number[] = [], P = new Float32Array(M * M * 3); for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const n = j * M + i; P[n * 3] = LINES[i]; P[n * 3 + 1] = F[n]; P[n * 3 + 2] = LINES[j]; if (i < M - 1 && j < M - 1 && !(i >= LOW && i < LOW + N && j >= LOW && j < LOW + N)) I.push(n, n + M, n + M + 1, n, n + M + 1, n + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(tone), 3)); g.setIndex(I); g.computeVertexNormals(); if (this.ground) { this.group.remove(this.ground); this.ground.geometry.dispose(); } this.ground = new THREE.Mesh(g, this.mat); this.ground.receiveShadow = true; this.group.add(this.ground); wipe(this.fixed);
    this.rivers(); this.woods(v);
  }
  /** Height of the drawn ground. */
  y(x: number, z: number): number {
    if (x >= 0 && z >= 0 && x <= N && z <= N) return this.lift(x, z); const find = (v: number) => { let a = 0, b = M - 1; while (b - a > 1) { const m = (a + b) >> 1; if (LINES[m] <= v) a = m; else b = m; } return a; }, i = find(x), j = find(z), u = cl((x - LINES[i]) / (LINES[i + 1] - LINES[i])), w = cl((z - LINES[j]) / (LINES[j + 1] - LINES[j])), n = j * M + i, F = this.F; return (F[n] * (1 - u) + F[n + 1] * u) * (1 - w) + (F[n + M] * (1 - u) + F[n + M + 1] * u) * w;
  }
  /** A strip laid over the ground. */
  private strip(P: number[], C: number[], pts: P2[], wide: number, color: THREE.Color, low = -0.1, up = 0.05) {
    let a: number[] | null = null; for (let k = 0; k < pts.length; k++) { const [x, z] = pts[k], [px, pz] = pts[Math.max(0, k - 1)], [qx, qz] = pts[Math.min(pts.length - 1, k + 1)], m = Math.hypot(qx - px, qz - pz) || 1, sx = (-(qz - pz) / m) * wide * 0.5, sz = ((qx - px) / m) * wide * 0.5, h = (u: number, w: number) => Math.max(low, this.y(u, w)) + up, b = [x + sx, h(x + sx, z + sz), z + sz, x - sx, h(x - sx, z - sz), z - sz]; if (a) { P.push(a[0], a[1], a[2], b[0], b[1], b[2], b[3], b[4], b[5], a[0], a[1], a[2], b[3], b[4], b[5], a[3], a[4], a[5]); for (let q = 0; q < 6; q++) C.push(color.r, color.g, color.b); } a = b; }
  }
  private sheet(P: number[], C: number[], to: THREE.Group) { if (!P.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); const n = new Float32Array(P.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); const m = new THREE.Mesh(g, this.flat); m.receiveShadow = true; to.add(m); }
  /** Walk from one place to another in short steps, bending a little on the way. The same pair always bends the same way. */
  private walk(a: P2, b: P2, key: number, sway = 6): P2[] { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(d / 3)), o: P2[] = [], u = -(b[1] - a[1]) / (d || 1), w = (b[0] - a[0]) / (d || 1); for (let k = 0; k <= n; k++) { const t = k / n, e = Math.sin(Math.PI * t) * noise(this.seed + 71, key * 0.37, t * 2.3, 0.5) * sway; o.push([a[0] + (b[0] - a[0]) * t + u * e, a[1] + (b[1] - a[1]) * t + w * e]); } return o; }
  /** The tile on the border of the street map that best faces a place outside. */
  private rim(to: P2, water: boolean): P2 | null { let b: P2 | null = null, bs = 1.3; const a = Math.atan2(to[1] - MID, to[0] - MID), K = this.G.kind; for (let k = 0; k < N; k++) for (const [x, y] of [[k, 0], [N - 1, k], [k, N - 1], [0, k]]) { const kind = K[y * N + x]; if ((kind === 1) !== water) continue; let d = Math.abs(Math.atan2(y + 0.5 - MID, x + 0.5 - MID) - a); if (d > Math.PI) d = 2 * Math.PI - d; if (kind === 2) d += 0.35; if (d < bs) { bs = d; b = [x, y]; } } return b; }
  private stream = new Set<number>();
  private rivers() {
    this.stream.clear();
    const p = this.p, P: number[] = [], C: number[] = [], c = new THREE.Color('#37a39f'), key = (a: number, b: number) => Math.min(a, b) * 7 + Math.max(a, b), out = (j: number): P2 => { const to = this.spot.get(j)!, e = this.rim(to, true); if (e) return [e[0] + 0.5, e[1] + 0.5]; const d = Math.max(Math.abs(to[0] - MID), Math.abs(to[1] - MID)); return [MID + ((to[0] - MID) / d) * MID, MID + ((to[1] - MID) / d) * MID]; };
    // a river passes beside a town, not through its square
    const bank = (i: number): P2 => { const a = this.spot.get(i)!; if (!this.homes.has(i)) return a; const b = this.spot.get(p.down[i]) ?? [a[0] + 1, a[1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = unit(this.seed, 57, i) < 0.5 ? 13 : -13; return [a[0] - ((b[1] - a[1]) / d) * w, a[1] + ((b[0] - a[0]) / d) * w]; };
    for (const i of this.spot.keys()) { const j = p.down[i]; if (!(p.river[i] > 0) || !this.spot.has(j) || !p.land[i]) continue; const a = bank(i), b = bank(j); const from = i === this.cell ? out(j) : a, to = j === this.cell ? out(i) : b, l = this.walk(from, to, key(i, j), 7).filter(([x, z]) => !(x > 0.5 && z > 0.5 && x < N - 0.5 && z < N - 0.5)); const mouth = p.land[j] ? -1 : l.findIndex(([x, z], k) => this.y(x, z) < SEA - 0.03); if (mouth === 0) continue; if (mouth > 0) l.length = mouth + 1; for (const [x, z] of l) this.stream.add(Math.floor(x / 3) * 4000 + Math.floor(z / 3)); this.strip(P, C, l, 1.4 + Math.sqrt(p.river[i]) * 0.34, c, SEA + 0.01, 0.03); }
    this.sheet(P, C, this.fixed);
  }
  private woods(v: View) {
    const lots = new Map<string, THREE.Matrix4[]>(), q = new THREE.Quaternion(), up = V(0, 1, 0), g = hash(this.seed, 600, this.cell), own = Math.max(0.42, this.p.wood[this.cell]), out = (x: number, z: number) => Math.max(-x, -z, x - N, z - N);
    const plant = (x: number, z: number, k: number, size: number, plain = true) => { const h = this.y(x, z); if (h < -0.05 || h > 7.5 || this.flats.some(([a, b]) => Math.hypot(a - x, b - z) < 21)) return; const T = this.p.temp[this.q.cell] + 5 * (unit(this.s, 55, k) - 0.5), kind = `${T < 7 ? 'pine' : T > 21 ? 'palm' : unit(this.s, 53, k) > 0.8 ? 'pine' : 'oak'}${plain ? '~' : ''}`, m = size * (0.8 + 0.6 * unit(this.s, 54, k)); let l = lots.get(kind); if (!l) lots.set(kind, (l = [])); l.push(new THREE.Matrix4().compose(V(x, h, z), q.setFromAxisAngle(up, k), V(m, m, m))); };
    // just outside, the woods of the street map go on, thinning out
    let k = 0; const B = 34; for (let z = -B; z < N + B; z++) for (let x = -B; x < N + B; x++) { k++; const d = out(x + 0.5, z + 0.5); if (d <= 0 || unit(this.s, 50, k) < 0.25 + (d / B) * 0.75) continue; if (0.5 + 0.5 * noise(g + 3, x / 7, z / 7, 0.5) + 0.35 * noise(g + 1, x / 4, z / 4, 0.5) < 0.86 - 0.42 * own) continue; this.probe(x, z); plant(x + 0.3 + 0.4 * unit(this.s, 51, k), z + 0.5, k, 1, d > 5); }
    // farther off, forests stand where the planet has them, as large as they still are this year
    const far = (from: number, to: number, step: number, size: number, skip: number) => { for (let z = from; z < to; z += step) for (let x = from; x < to; x += step) { k++; const X = x + step * unit(this.s, 50, k), Z = z + step * unit(this.s, 51, k), d = out(X, Z); if (d < skip) continue; this.probe(X, Z); const c = this.q.cell, w = 0.5 * (v.wood[c] + this.p.wood[c]); if (0.5 + 0.75 * noise(this.s + 36, X / 21, Z / 21, 0.5) + 0.2 * (unit(this.s, 52, k) - 0.5) < 1.02 - 0.72 * w) continue; plant(X, Z, k, size); } };
    far(-125, N + 125, 3.7, 1.5, 14); far(-RIM * 0.92, N + RIM * 0.92, 11, 3.2, 122); this.stand(lots, this.fixed, n => this.far.get(n) ?? this.geo(n, 0, 0, 0, 0, 0));
  }
  /** Trees for the distance: a tenth of the faces of those in the streets. */
  private far = new Map<string, THREE.BufferGeometry>([['oak~', solid([[cyl(0.05, 0.08, 0.4, 0, 3), '#6f4b34'], [new THREE.IcosahedronGeometry(0.42, 0).translate(0, 0.72, 0), '#6b9c50']])], ['pine~', solid([[cone(0.38, 0.95, 0.15, 5), '#46805f']])], ['palm~', solid([[cyl(0.05, 0.08, 0.95, 0, 3), '#a97c50'], ...[0, 1, 2, 3].map(k => [new THREE.ConeGeometry(0.15, 0.66, 3).scale(1, 1, 0.35).rotateX(1.95).translate(0, 0.86, 0.28).rotateY(k * 1.57), k % 2 ? '#6f9f4c' : '#5f8f46'] as [THREE.BufferGeometry, string])])]]);
  /** Draw many copies of a few shapes. They are grouped by district, so that what is out of view costs nothing. */
  private stand(lots: Map<string, THREE.Matrix4[]>, to: THREE.Group, geo: (k: string) => THREE.BufferGeometry) { for (const [k, l] of lots) { const part = new Map<number, THREE.Matrix4[]>(); for (const m of l) { const d = Math.floor((m.elements[12] + 600) / 130) * 100 + Math.floor((m.elements[14] + 600) / 130), q = part.get(d); if (q) q.push(m); else part.set(d, [m]); } for (const q of part.values()) { const o = new THREE.InstancedMesh(geo(k), this.mat, q.length); q.forEach((m, n) => o.setMatrixAt(n, m)); o.computeBoundingSphere(); to.add(o); } } }
  private geo(key: string, v: number, tier: number, hue: number, era: number, style: number) { const k = `${key}|${v}|${tier}|${hue}|${era}|${style}`; let g = this.kit.get(k); if (!g) { g = model(key, era, v, style, HUES[hue], tier); this.kit.set(k, g); } return g; }

  // --------------------------------------------------------------- the people in it
  private settle(v: View, here: Settlement[]) {
    wipe(this.lived); this.gates.clear(); this.ports.clear(); const P: number[] = [], C: number[] = [], lots = new Map<string, THREE.Matrix4[]>(), q = new THREE.Quaternion(), up = V(0, 1, 0), paint = (this.ground!.geometry.attributes.color as THREE.BufferAttribute), A = paint.array as Float32Array;
    for (let n = 0; n < M * M; n++) { const o = this.wet[n] ? -1 : this.realm.get(this.who[n]) ?? -1; if (o < 0) for (let k = 0; k < 3; k++) A[n * 3 + k] = this.tone[n * 3 + k]; else { col.set(HUES[v.civs[o].hue]); const t = 0.13 * ease((Math.abs(LINES[n % M] - MID) + Math.abs(LINES[Math.floor(n / M)] - MID) - MID) / 60); A[n * 3] = this.tone[n * 3] * (1 - t) + col.r * t; A[n * 3 + 1] = this.tone[n * 3 + 1] * (1 - t) + col.g * t; A[n * 3 + 2] = this.tone[n * 3 + 2] * (1 - t) + col.b * t; } } paint.needsUpdate = true;
    const put = (c: Civ, k: string, vv: number, tier: number, x: number, z: number, turn: number, s = 1) => { const h = this.y(x, z), key = `${k}|${vv}|${tier}|${c.hue}|${c.era}|${c.lang % 3}`; let l = lots.get(key); if (!l) lots.set(key, (l = [])); l.push(new THREE.Matrix4().compose(V(x, Math.max(h, SEA), z), q.setFromAxisAngle(up, turn), V(s, s, s))); };
    const dirt = new THREE.Color('#cdb084'),  stone = new THREE.Color('#b9adb1'), quarter = Math.PI / 2;
    this.borders(v, P, C); this.trail.clear(); this.lanes(v, P, C, dirt, stone);
    for (const t of here) {
      const c = v.civs[t.civ], [cx, cz] = this.spot.get(t.cell)!, real = (this.cv.near ?? []).find(o => o.id === t.id); if (Math.max(Math.abs(cx - MID), Math.abs(cz - MID)) > RIM) continue;
      if (real) { // another town someone governs: its own streets and houses
        const ox = cx - MID, oz = cz - MID; for (const [bt, x, y, k, site] of real.b) { const T = BT[bt], X = ox + x + T.size / 2, Z = oz + y + T.size / 2, h = this.y(X, Z); if (h < SEA && T.site !== 'water') continue; if (site) put(c, 'site', 0, 0, X, Z, 0, T.size / 2); else put(c, T.key, bt === BI.house ? (x * 7 + y) % 3 : 0, bt === BI.house ? k : 0, X, Z, quarter * ((x + y) & 3)); }
        for (const i of real.road) { const x = ox + (i % N), z = oz + Math.floor(i / N); if (this.y(x + 0.5, z + 0.5) >= SEA) this.strip(P, C, [[x, z + 0.5], [x + 1, z + 0.5]], 1, dirt, SEA, 0.03); } continue;
      }
      // a town left to itself: as many roofs as its people need, around a square where the roads meet
      const n = Math.round(Math.min(112, 5 + folk(t) ** 0.42 * 0.62)), S = hash(this.seed, 701, t.id), G = 2.3, plots: [number, number, number][] = []; for (let a = -13; a <= 13; a++) for (let b = -13; b <= 13; b++) if (a % 4 && b % 4) plots.push([a, b, Math.hypot(a, b) + 2.2 * unit(S, a + 20, b + 20)]); plots.sort((x, y) => x[2] - y[2]); let k = 0, out = 0; const grand = ([['temple', 34], ['market', 14], ['school', 60], ['guard', 24]] as [string, number][]).filter(g => n >= g[1]);
      for (const [a, b, r] of plots) { if (k >= n) break; const x = cx + a * G, z = cz + b * G; if (this.y(x, z) < SEA + 0.04 || !this.clear(x, z, 0.6)) continue; k++; out = Math.max(out, r * G); if (k <= grand.length) { put(c, grand[k - 1][0], 0, 0, x, z, 0, 0.8); continue; } const u = unit(S, 3, k); put(c, 'house', k % 3, c.era > 1 && k < n * 0.18 ? 2 : c.era > 0 && k < n * 0.5 ? 1 : 0, x, z, quarter * Math.floor(u * 4), 0.95 + 0.15 * u); }
      put(c, 'hall', 0, 0, cx, cz, 0, 1.1); const arm = Math.min(26, out * 0.86); this.strip(P, C, this.walk([cx - arm, cz], [cx + arm, cz], 1, 0), 1.5, dirt); this.strip(P, C, this.walk([cx, cz - arm], [cx, cz + arm], 1, 0), 1.5, dirt);
      for (let f = 0; f < 4 + n / 6; f++) { const a = f * 2.4 + unit(S, 5, f), r = out + 5 + 7 * unit(S, 6, f), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, h = this.y(x, z); if (h > SEA + 0.1 && h < 1.2 && this.clear(x, z, 2)) put(c, f % 5 === 3 ? 'sheep' : f % 7 === 5 ? 'mill' : 'farm', 0, 0, x, z, quarter * (f & 1), f % 7 === 5 ? 1.2 : 1.1); }
    }
    this.sheet(P, C, this.lived); this.stand(lots, this.lived, key => { const [k, vv, tier, hue, era, style] = key.split('|'); return this.geo(k, +vv, +tier, +hue, +era, +style); });
    const all = here.map(t => { const [x, z] = this.spot.get(t.cell)!, d = Math.hypot(x - MID, z - MID); return { id: t.id, x, z, d, way: WAYS[(Math.round(Math.atan2(x - MID, MID - z) / (Math.PI / 4)) + 8) % 8] }; }); this.near = all.filter(o => o.d < RIM).sort((a, b) => a.d - b.d);
  }
  /** Dashes along the line where one people's land ends. */
  private borders(v: View, P: number[], C: number[]) {
    for (const [i, a] of this.spot) for (let r = 0; r < 6; r++) { const j = this.p.nbr[i * 6 + r], b = this.spot.get(j), o = this.realm.get(i) ?? -1; if (!b || o < 0 || this.realm.get(j) === o) continue; const mx = (a[0] * 0.52 + b[0] * 0.48), mz = (a[1] * 0.52 + b[1] * 0.48), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = -(b[1] - a[1]) / d, w = (b[0] - a[0]) / d; col.set(HUES[v.civs[o].hue]); const c = col.clone(), n = Math.max(2, Math.round((d * 0.577) / 4)), step = (d * 0.577) / n; for (let k = 0; k < n; k++) { const s0 = (k - n / 2 + 0.18) * step, s1 = s0 + step * 0.64, p0: P2 = [mx + u * s0, mz + w * s0], p1: P2 = [mx + u * s1, mz + w * s1]; if ([p0, p1].some(([x, z]) => (x > -1 && z > -1 && x < N + 1 && z < N + 1) || this.y(x, z) < SEA)) continue; this.strip(P, C, [p0, [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], p1], 0.7, c, SEA, 0.09); } }
  }
  /** From the border of the street map to the streets of the town, around whatever stands in the way. */
  private gate(to: number): P2[] {
    const old = this.gates.get(to); if (old) return old; const e = this.rim(this.spot.get(to)!, false), { kind } = this.G, c = this.cv.city, L = this.L; if (!e) { this.gates.set(to, []); return []; }
    const cost = new Float32Array(N * N).fill(1e9), from = new Int32Array(N * N).fill(-1), s = e[1] * N + e[0], open = [s]; cost[s] = 0; let end = -1; while (open.length) { let b = 0; for (let k = 1; k < open.length; k++) if (cost[open[k]] < cost[open[b]]) b = k; const i = open.splice(b, 1)[0]; if (c.road[i] && L.dist[i] >= 0) { end = i; break; } const x = i % N, y = Math.floor(i / N); if (Math.hypot(x + 0.5 - MID, y + 0.5 - MID) < 2.6) { end = i; break; } for (const [q, r] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + q, Y = y + r; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const j = Y * N + X, w = cost[i] + (L.occ[j] >= 0 ? 40 : kind[j] === 1 ? 14 : kind[j] === 2 ? 4 : this.G.tree[j] ? 1.8 : 1); if (w < cost[j]) { if (cost[j] === 1e9) open.push(j); cost[j] = w; from[j] = i; } } }
    const way: P2[] = []; for (let i = end; i >= 0; i = from[i]) way.push([(i % N) + 0.5, Math.floor(i / N) + 0.5]); const [ex, ey] = e, off: P2 = [ex === 0 ? 0 : ex === N - 1 ? N : ex + 0.5, ey === 0 ? 0 : ey === N - 1 ? N : ey + 0.5]; way.push(off); const smooth = way.map((q, k): P2 => (k === 0 || k === way.length - 1 ? q : [(way[k - 1][0] + 2 * q[0] + way[k + 1][0]) / 4, (way[k - 1][1] + 2 * q[1] + way[k + 1][1]) / 4])); this.gates.set(to, smooth); return smooth;
  }
  /** From the quay, over the water of the street map, to the open sea. */
  private quay(to: number): P2[] {
    const old = this.ports.get(to); if (old) return old; const e = this.rim(this.spot.get(to)!, true), K = this.G.kind, c = this.cv.city; let way: P2[] = []; if (e) { const from = new Int32Array(N * N).fill(-2), s = e[1] * N + e[0], Q = [s]; from[s] = -1; const dock = c.b.filter(b => BT[b.t].key === 'harbour' || BT[b.t].key === 'fishery').sort((a, b) => +(BT[b.t].key === 'harbour') - +(BT[a.t].key === 'harbour'))[0], tx = dock ? dock.x + 1.5 : MID, ty = dock ? dock.y + 1.5 : MID; let best = s, bd = 1e9; for (let q = 0; q < Q.length; q++) { const i = Q[q], x = i % N, y = Math.floor(i / N), d = Math.hypot(x + 0.5 - tx, y + 0.5 - ty); if (d < bd) { bd = d; best = i; } for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= N || Y >= N || K[Y * N + X] !== 1 || from[Y * N + X] !== -2) continue; from[Y * N + X] = i; Q.push(Y * N + X); } } for (let i = best; i >= 0; i = from[i]) way.push([(i % N) + 0.5, Math.floor(i / N) + 0.5]); }
    way = way.filter((_, k) => k === 0 || k === way.length - 1 || k % 3 === 0); this.ports.set(to, way); return way;
  }
  /** Roads and sea lanes of the world, and what travels on them. */
  private lanes(v: View, P: number[], C: number[], dirt: THREE.Color, stone: THREE.Color) {
    this.movers = []; const done = new Set<string>(), modern = this.cv.civ.era >= 6, inTown = (g: P2[]): P2[] => { if (!g.length) return g; const o: P2[] = [], s = Math.floor(g[0][1]) * N + Math.floor(g[0][0]); let k = 0; for (let i = this.L.from[s]; i >= 0 && k < 40; i = this.L.from[i], k++) o.unshift([(i % N) + 0.5, Math.floor(i / N) + 0.5]); return [...o, ...g]; };
    for (const r of [...v.routes].sort((a, b) => b.flow - a.flow)) {
      const runs: number[][] = [[]]; for (const c of r.path) if (this.spot.has(c) && Math.max(Math.abs(this.spot.get(c)![0] - MID), Math.abs(this.spot.get(c)![1] - MID)) < RIM * 1.05) runs[runs.length - 1].push(c); else if (runs[runs.length - 1].length) runs.push([]);
      for (const run of runs) {
        if (run.length < 2) continue; const parts: P2[][] = [[]], push = (l: P2[]) => { const w = parts[parts.length - 1]; for (const q of l) w.push(q); };
        for (let k = 0; k + 1 < run.length; k++) { const a = run[k], b = run[k + 1], key = `${Math.min(a, b)}-${Math.max(a, b)}`, mine = a === this.cell, theirs = b === this.cell, end = mine ? b : a, door = mine || theirs ? (r.sea ? this.quay(end) : this.gate(end)) : null, tip: P2 | null = door?.length ? door[door.length - 1] : null, lo = Math.min(a, b), base = this.walk(mine && tip ? tip : theirs && tip ? this.spot.get(a)! : this.spot.get(lo)!, mine ? this.spot.get(b)! : theirs && tip ? tip : this.spot.get(lo === a ? b : a)!, lo * 3 + Math.max(a, b)), leg = !mine && !theirs && lo !== a ? [...base].reverse() : base;
          if (!r.sea && !done.has(key)) { done.add(key); for (const [x, z] of leg) this.trail.add(Math.floor(x / 3) * 4000 + Math.floor(z / 3)); const big = r.flow > 60; this.strip(P, C, leg, big ? 1.7 : 1.15, modern && big ? stone : dirt); if (door?.length) this.strip(P, C, door, 0.36, track, -0.1, 0.028); /* a cart track over the grass, so that nobody takes it for a street */ } if (mine && door) push(r.sea ? door : inTown(door)); push(leg); if (theirs) { if (door) push([...(r.sea ? door : inTown(door))].reverse()); if (k + 2 < run.length) parts.push([]); } }
        for (const w of parts) { if (w.length < 3 || this.movers.length > 60) continue; const pts = (r.sea ? w.filter(([x, z], k) => k === 0 || this.y(x, z) < SEA + 0.02) : w).map(([x, z]) => V(x, r.sea ? SEA - 0.02 : Math.max(-0.1, this.y(x, z)) + 0.06, z)); if (pts.length < 3) continue; const at = [0]; for (let k = 1; k < pts.length; k++) at.push(at[k - 1] + pts[k].distanceTo(pts[k - 1])); const long = at[at.length - 1], owner = v.towns.find(t => t.id === r.a); if (long < 12) continue; const n = Math.min(4, 1 + Math.floor(long / 130) + (r.flow > 40 ? 1 : 0)); for (let k = 0; k < n; k++) this.movers.push({ p: pts, at, long, ship: r.sea, hue: HUES[v.civs[owner?.civ ?? 0].hue], o: unit(this.seed, r.a * 31 + r.b, k), n: r.sea ? 1 : 3 }); }
      }
    }
  }
  /** Ground taken by roads, in squares three tiles wide. Rivers are kept in `stream`. */
  private trail = new Set<number>();
  private clear(x: number, z: number, room: number) { for (const [a, b] of [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]]) { const k = Math.floor((x + a) / 3) * 4000 + Math.floor((z + b) / 3); if (this.trail.has(k) || this.stream.has(k)) return false; } return true; }
  private label(v: View, here: Settlement[]) {
    const me = this.cv.civ.id, big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : `${Math.round(n)}`), rel = new Map<number, string>(), foe = new Set<number>(); for (const r of v.rels) { if (r.a !== me && r.b !== me) continue; const o = r.a === me ? r.b : r.a; rel.set(o, r.war ? 'at war with you' : r.ally ? 'ally' : r.trade ? 'trade partner' : ''); if (r.war) foe.add(o); }
    this.marks = here.filter(t => { const [x, z] = this.spot.get(t.cell)!; return Math.hypot(x - MID, z - MID) < RIM; }).map(t => { const [x, z] = this.spot.get(t.cell)!, c = v.civs[t.civ], how = t.civ === me ? 'your people' : rel.get(t.civ) || ''; return { id: `t${t.id}`, kind: 'town' as const, ref: t.id, p: V(x, Math.max(0, this.y(x, z)) + 4.5, z), title: t.name, note: `${t.civ === me ? '' : `${c.name}, `}${how ? `${how}, ` : ''}${big(folk(t))}`, color: HUES[c.hue], war: foe.has(t.civ), size: folk(t) }; }); this.foes = foe;
  }
  private foes = new Set<number>();
  private muster(list: Force[], v: View) {
    const old = new Map(this.hosts.map(h => [h.f.id, h])), me = this.cv.civ.id; this.hosts = []; for (const f of list) {
      const a = this.spot.get(f.cell); if (!a) continue; const home = (c: number, s: P2): P2 => { if (c !== this.cell && !v.towns.some(t => t.cell === c)) return s; const next = f.path.length ? this.spot.get(f.path[0]) : null, w0 = next && c === f.cell ? Math.atan2(next[1] - s[1], next[0] - s[0]) : unit(77, f.id) * 6.283, r = c === this.cell ? MID + 9 : 25; let w = w0; if (!(next && c === f.cell) && f.men >= 1) for (let k = 0; k < 14; k++) { const a = w0 + ((k + 1) >> 1) * (k & 1 ? 0.45 : -0.45), m = c === this.cell ? (MID + 7) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) : 25; if ([0, 5].every(e => this.y(s[0] + Math.cos(a) * (m + e), s[1] + Math.sin(a) * (m + e)) > SEA + 0.08)) { w = a; break; } } let x = s[0] + Math.cos(w) * r, z = s[1] + Math.sin(w) * r; if (c === this.cell) { const m = (MID + 7) / Math.max(Math.abs(Math.cos(w)), Math.abs(Math.sin(w))); x = s[0] + Math.cos(w) * m; z = s[1] + Math.sin(w) * m; } return [x, z]; };
      let [x, z] = home(f.cell, a); const b = f.path.length ? this.spot.get(f.path[0]) : null; let turn = unit(78, f.id) * 6.283; if (b) { const [u, w] = home(f.path[0], b), t = Math.min(1, f.prog); turn = Math.atan2(u - x, w - z); x += (u - x) * t; z += (w - z) * t; } if (Math.hypot(x - MID, z - MID) > RIM) continue; const h = this.y(x, z), sea = f.men < 1 || (h < SEA && f.ships > 0), to = V(x, sea ? SEA - 0.02 : Math.max(h, SEA) + 0.02, z), was = old.get(f.id); this.hosts.push({ f, to, at: was ? was.at : to.clone(), turn, hue: HUES[v.civs[f.civ].hue], sea });
      this.marks.push({ id: `f${f.id}`, kind: 'force', ref: f.id, p: to.clone().setY(to.y + 3.4), title: `${v.civs[f.civ].name}: ${f.name}`, note: [f.men >= 1 ? `${Math.round(f.men).toLocaleString('en')} soldiers` : '', f.ships > 0 ? `${Math.ceil(f.ships)} ship${f.ships > 1 ? 's' : ''}` : '', ...roll(f.u, n => n.toLocaleString('en')).slice(0, 2)].filter(Boolean).join(', '), color: HUES[v.civs[f.civ].hue], war: this.foes.has(f.civ), size: f.men + f.ships * 500 + (f.civ === me ? 1e6 : 0) });
    }
  }

  // --------------------------------------------------------------- in motion
  frame(t: number, dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), at = V(0, 0, 0), along = (w: Mover, d: number): number => { let u = d % (2 * w.long); if (u < 0) u += 2 * w.long; const back = u > w.long; if (back) u = 2 * w.long - u; let a = 0, b = w.at.length - 1; while (b - a > 1) { const k = (a + b) >> 1; if (w.at[k] <= u) a = k; else b = k; } const f = (u - w.at[a]) / Math.max(1e-6, w.at[b] - w.at[a]), s = back ? -1 : 1, dx = (w.p[b].x - w.p[a].x) * s, dz = (w.p[b].z - w.p[a].z) * s, l = Math.hypot(dx, dz) || 1; at.copy(w.p[a]).lerp(w.p[b], f); at.x -= (dz / l) * 0.24; at.z += (dx / l) * 0.24; return Math.atan2(dx, dz); };
    let c = 0, s = 0; for (const w of this.movers) for (let k = 0; k < w.n; k++) { const turn = along(w, w.o * 2 * w.long + t * (w.ship ? 2.6 : 1.7) - k * 0.95); q.setFromAxisAngle(up, turn); if (w.ship) { if (s >= 90) continue; m.compose(V(at.x, at.y + 0.03 * Math.sin(t * 1.7 + w.o * 9), at.z), q, V(0.95, 0.95, 0.95)); this.ships.setMatrixAt(s, m); this.ships.setColorAt(s++, col.set(w.hue).lerp(new THREE.Color('#fff'), 0.35)); } else { if (c >= 220) continue; m.compose(at, q, V(1.5, 1.5, 1.5)); this.carts.setMatrixAt(c, m); this.carts.setColorAt(c++, col.set('#fff')); } }
    const nk = UNITS.map(() => 0); let n = 0, b = 0, f = 0; for (const h of this.hosts) { h.at.lerp(h.to, 1 - Math.exp(-dt * 3)); q.setFromAxisAngle(up, h.turn); const cx = Math.cos(h.turn), sx = Math.sin(h.turn), put = (u: number, w: number, y: number, k: number) => m.compose(V(h.at.x + u * cx + w * sx, y, h.at.z - u * sx + w * cx), q, V(k, k, k)); col.set(h.hue).lerp(new THREE.Color('#fff'), 0.12); const ground = (u: number, w: number) => Math.max(SEA, this.y(h.at.x + u * cx + w * sx, h.at.z - u * sx + w * cx));
      if (h.f.ships > 0) for (let k = 0; k < Math.min(9, Math.ceil(h.f.ships)) && f < 160; k++) { const u = ((k % 3) - 1) * 2.6, w = -Math.floor(k / 3) * 3.4; if (!h.sea && this.y(h.at.x + u, h.at.z + w) >= SEA) continue; put(u, w, SEA - 0.02 + 0.03 * Math.sin(t * 1.5 + k), 1.15); this.fleet.setMatrixAt(f, m); this.fleet.setColorAt(f++, col); }
      if (h.f.u) { let line = 0; UNITS.forEach((x, k) => { const have = h.f.u![k]; if (have < 0.5 || k === U.missiles || (k === U.warships) !== h.sea && k !== U.planes) return; const show = Math.min(k === U.archers ? 24 : 9, Math.max(1, Math.round(Math.log2(1 + have) * (k === U.archers ? 2.2 : 0.95)))), big = k === U.archers ? 2.1 : k === U.warships ? 1.5 : 1.35; if (k === U.planes) { for (let j = 0; j < show && nk[k] < 240; j++) { const a = t * 0.55 + (j / show) * 6.283, r = 7 + (j % 3) * 1.6; m.compose(V(h.at.x + Math.cos(a) * r, Math.max(0, h.at.y) + 6.5 + (j % 3) * 0.8, h.at.z + Math.sin(a) * r), q.setFromAxisAngle(up, -a), V(1.5, 1.5, 1.5)); this.kinds[k].setMatrixAt(nk[k], m); this.kinds[k].setColorAt(nk[k]++, col); } q.setFromAxisAngle(up, h.turn); return; } line++; for (let j = 0; j < show && nk[k] < 240; j++) { const wide = k === U.archers ? 12 : k === U.warships ? 3 : 5, u = ((j % wide) - (Math.min(show, wide) - 1) / 2) * (k === U.archers ? 0.42 : k === U.warships ? 3 : 1.25), w = (h.sea ? 3.4 : 1.1) + line * (h.sea ? 3 : 1.35) + Math.floor(j / wide) * (k === U.archers ? 0.5 : 1.4); put(u, w, h.sea ? SEA : ground(u, w), big); this.kinds[k].setMatrixAt(nk[k], m); this.kinds[k].setColorAt(nk[k]++, col); } }); }
      if (h.sea) continue; const men = Math.min(60, Math.max(6, Math.round(Math.sqrt(h.f.men) / 1.6))), row = Math.ceil(Math.sqrt(men * 1.7)); for (let k = 0; k < men && n < 1400; k++) { const u = ((k % row) - (row - 1) / 2) * 0.42, w = -Math.floor(k / row) * 0.5; put(u, w, ground(u, w) + (h.f.path.length ? 0.03 * Math.abs(Math.sin(t * 6 + k)) : 0), 2.1); this.men.setMatrixAt(n, m); this.men.setColorAt(n++, col); } if (b < 120) { put(0, 0.7, ground(0, 0.7), 1.25); this.banners.setMatrixAt(b, m); this.banners.setColorAt(b++, col.set(h.hue)); } }
    for (const [x, k] of [[this.carts, c], [this.ships, s], [this.men, n], [this.banners, b], [this.fleet, f], ...this.kinds.map((x, k): [THREE.InstancedMesh, number] => [x, nk[k]])] as [THREE.InstancedMesh, number][]) { x.count = k; x.instanceMatrix.needsUpdate = true; if (x.instanceColor) x.instanceColor.needsUpdate = true; }
  }
}
const folk = (t: Settlement) => t.kids + t.adults + t.elders;
function wipe(g: THREE.Group) { for (const o of [...g.children]) { g.remove(o); if (o instanceof THREE.InstancedMesh) o.dispose(); else if (o instanceof THREE.Mesh) o.geometry.dispose(); } }
