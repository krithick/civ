/** The 3D world: hex terrain, borders, towns that grow through the ages, routes, wars, labels. */
import * as THREE from 'three';
import type { Planet } from '../engine/planet.ts';
import { B, D } from '../engine/planet.ts';
import type { Settlement } from '../engine/state.ts';
import type { View } from './worker.ts';
import { U, UNITS } from '../engine/units.ts';
import { model } from './models.ts';
import { RES } from '../engine/supply.ts';

/** The first six pass colour-blindness checks as neighbours on the dark panel; every use is also labelled by name. */
export const HUES = ['#3aa0d8', '#e2705a', '#2fa59b', '#c98f0e', '#dd5f9b', '#5f9a35', '#9a80e6', '#ea8a33', '#adb83e', '#c8483d', '#6f8dea', '#c886da', '#f3a896', '#8fcdea', '#f5d580', '#93d6ae', '#f2abc9', '#c6b5f4', '#f7c08c', '#9bdfd8', '#dbe08c', '#a5534c', '#5a76c8', '#9a68aa'];
const BIOME = ['#0f5c68', '#2b9a97', '#f4efe8', '#b7b39a', '#4f7d62', '#6b9c50', '#a8b65a', '#c6b36b', '#e8cd90', '#cdb058', '#2f7b4b', '#a78f80'];
export type Layer = 'political' | 'terrain' | 'trade' | 'people' | 'wealth' | 'happy' | 'faith' | 'rain' | 'heat' | 'soil' | 'forest' | 'dirt' | 'ores';
export const LAYERS: { key: Layer; name: string; note: string; ramp?: [string, string, string?]; ends?: [string, string] }[] = [
  { key: 'political', name: 'Territory', note: 'Who holds the land' }, { key: 'terrain', name: 'Terrain', note: 'Biomes, farmland and rivers' },
  { key: 'trade', name: 'Trade', note: 'Goods on the move. Brighter lanes carry more' }, { key: 'people', name: 'Population', note: 'People living near each cell', ramp: ['#4b2438', '#ffd36b'], ends: ['Empty', 'Dense'] }, { key: 'wealth', name: 'Income', note: 'Output per head', ramp: ['#4b2438', '#6fe0c4'], ends: ['Poor', 'Rich'] },
  { key: 'happy', name: 'Happiness', note: 'Mood of each settlement', ramp: ['#e2553d', '#59414f', '#4cc3b4'], ends: ['Miserable', 'Content'] }, { key: 'faith', name: 'Religion', note: 'Faith of each settlement' },
  { key: 'rain', name: 'Rainfall', note: 'Yearly average', ramp: ['#ecd9a0', '#1c6fae'], ends: ['Dry', 'Wet'] }, { key: 'heat', name: 'Temperature', note: 'Includes warming so far', ramp: ['#7fc4ea', '#f3ead9', '#dd4f35'], ends: ['Cold', 'Hot'] },
  { key: 'soil', name: 'Soil health', note: 'Worn soils feed fewer people', ramp: ['#d1503a', '#e8dcae', '#4b8f4b'], ends: ['Exhausted', 'Fresh'] }, { key: 'forest', name: 'Forest lost', note: 'Compared with untouched land', ramp: ['#2f7b4b', '#e3b15c'], ends: ['Intact', 'Cleared'] },
  { key: 'dirt', name: 'Pollution', note: 'Smoke and waste', ramp: ['#8fb99b', '#3c2430'], ends: ['Clean', 'Foul'] },
  { key: 'ores', name: 'Resources', note: 'Fields of oil, coal, iron and horses' },
];

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rgb = (h: string) => { const c = new THREE.Color(h); return [c.r, c.g, c.b] as const; }; // linear
const mix = (a: readonly number[], b: readonly number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] as const;
const cl = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ORE = new Map(RES.map(q => [q.dep, { ...q, c: rgb(q.color) }])), hueRgb = HUES.map(rgb), bioRgb = BIOME.map(rgb), FARM = rgb('#dcc265'), CITY = rgb('#b9a7a3'), SOOT = rgb('#3a2a30');

/** Geometry shared by every world shown for one planet. */
export class Relief {
  p: Planet; r: Float32Array; ring: number[][] = []; corner: Float32Array[] = []; geo: THREE.BufferGeometry; rivers: THREE.BufferGeometry; tw: number;
  constructor(p: Planet) {
    this.p = p; const { n, pos, tri, nbr } = p, r = (this.r = new Float32Array(n)); this.tw = Math.ceil(Math.sqrt(n));
    for (let i = 0; i < n; i++) r[i] = p.land[i] ? 1.0045 + p.elev[i] * 0.052 : p.biome[i] === B.ICE ? 1.003 : 1;
    // corner of each cell = centre of a grid triangle; order neighbours around the cell
    const triOf: number[][] = Array.from({ length: n }, () => []), mid: number[][] = [];
    for (let t = 0; t < tri.length; t += 3) { const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]]; let x = 0, y = 0, z = 0; for (const i of [a, b, c]) { x += pos[i * 3]; y += pos[i * 3 + 1]; z += pos[i * 3 + 2]; } const m = 1 / Math.hypot(x, y, z); mid.push([x * m, y * m, z * m]); for (const i of [a, b, c]) triOf[i].push(t / 3); }
    for (let i = 0; i < n; i++) {
      const ts = triOf[i], out = [ts[0]], nb: number[] = [], has = (t: number, v: number) => tri[t * 3] === v || tri[t * 3 + 1] === v || tri[t * 3 + 2] === v, third = (t: number, v: number) => [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]].find(q => q !== i && q !== v)!;
      let edge = [tri[ts[0] * 3], tri[ts[0] * 3 + 1], tri[ts[0] * 3 + 2]].find(q => q !== i)!; edge = third(ts[0], edge);
      while (out.length < ts.length) { nb.push(edge); const nx = ts.find(t => !out.includes(t) && has(t, edge))!; edge = third(nx, edge); out.push(nx); } nb.push(edge);
      // Every ring runs anticlockwise seen from space, so neighbouring cells agree on their shared edge.
      const [u, v] = [mid[out[0]], mid[out[1]]], turn = pos[i * 3] * (u[1] * v[2] - u[2] * v[1]) + pos[i * 3 + 1] * (u[2] * v[0] - u[0] * v[2]) + pos[i * 3 + 2] * (u[0] * v[1] - u[1] * v[0]);
      if (turn < 0) { out.reverse(); nb.reverse(); nb.push(nb.shift()!); }
      this.ring.push(nb); this.corner.push(Float32Array.from(out.flatMap(t => mid[t])));
    }
    // nb[k] lies between corner[k] and corner[k+1]
    const P: number[] = [], C: number[] = [], N: number[] = [], ab = V(0, 0, 0), ac = V(0, 0, 0), nn = V(0, 0, 0);
    const face = (a: number[], b: number[], c: number[]) => { ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); ac.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); nn.crossVectors(ab, ac).normalize(); if (nn.x * a[0] + nn.y * a[1] + nn.z * a[2] < 0) { [b, c] = [c, b]; nn.negate(); } for (const v of [a, b, c]) { P.push(v[0], v[1], v[2]); C.push(v[3]); N.push(nn.x, nn.y, nn.z); } };
    for (let i = 0; i < n; i++) { const k = this.ring[i].length, c = [pos[i * 3] * r[i], pos[i * 3 + 1] * r[i], pos[i * 3 + 2] * r[i], i]; for (let q = 0; q < k; q++) face(c, this.rim(i, q, 0.84), this.rim(i, (q + 1) % k, 0.84)); }
    for (let i = 0; i < n; i++) this.ring[i].forEach((j, q) => { if (j < i) return; const k = this.ring[i].length, a = this.rim(i, q, 0.84), b = this.rim(i, (q + 1) % k, 0.84), w = this.ring[j].indexOf(i), l = this.ring[j].length, c = this.rim(j, w, 0.84), d = this.rim(j, (w + 1) % l, 0.84); face(a, b, c); face(a, c, d); });
    for (let t = 0; t < tri.length; t += 3) { const v = [tri[t], tri[t + 1], tri[t + 2]].map(i => this.rim(i, this.near(i, mid[t / 3]), 0.84)); face(v[0], v[1], v[2]); }
    this.geo = new THREE.BufferGeometry(); this.geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); this.geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); this.geo.setAttribute('cell', new THREE.Float32BufferAttribute(C, 1)); this.geo.computeBoundingSphere();
    // rivers as ribbons from cell to downstream cell
    const R: number[] = [];
    for (let i = 0; i < n; i++) if (p.river[i] > 0 && p.down[i] >= 0) { const j = p.down[i], a = this.at(i, 0.0014), b = this.at(j, 0.0014), wide = (q: number) => 0.0004 + 0.0019 * cl(Math.sqrt(p.river[q] / 70)), w0 = wide(i), w1 = p.land[j] ? wide(j) : w0 * 1.5, s = V(0, 0, 0).crossVectors(a, b).normalize(), m = a.clone().add(b).setLength(Math.max(a.length(), b.length()) + 0.0006); for (const [u, v, x, y] of [[a, m, w0, (w0 + w1) / 2], [m, b, (w0 + w1) / 2, w1]] as [THREE.Vector3, THREE.Vector3, number, number][]) { const [p1, p2, p3, p4] = [u.clone().addScaledVector(s, x), u.clone().addScaledVector(s, -x), v.clone().addScaledVector(s, y), v.clone().addScaledVector(s, -y)]; for (const q of [p1, p2, p3, p3, p2, p4]) R.push(q.x, q.y, q.z); } }
    this.rivers = new THREE.BufferGeometry(); this.rivers.setAttribute('position', new THREE.Float32BufferAttribute(R, 3));
    void nbr;
  }
  private near(i: number, m: number[]) { const c = this.corner[i]; let b = 0, bd = 9; for (let q = 0; q < c.length / 3; q++) { const d = (c[q * 3] - m[0]) ** 2 + (c[q * 3 + 1] - m[1]) ** 2 + (c[q * 3 + 2] - m[2]) ** 2; if (d < bd) { bd = d; b = q; } } return b; }
  rim(i: number, q: number, f: number, lift = 0): number[] { const p = this.p.pos, c = this.corner[i], r = this.r[i] + lift, x = p[i * 3] + (c[q * 3] - p[i * 3]) * f, y = p[i * 3 + 1] + (c[q * 3 + 1] - p[i * 3 + 1]) * f, z = p[i * 3 + 2] + (c[q * 3 + 2] - p[i * 3 + 2]) * f; return [x * r, y * r, z * r, i]; }
  at(i: number, lift = 0) { const p = this.p.pos, r = this.r[i] + lift; return V(p[i * 3] * r, p[i * 3 + 1] * r, p[i * 3 + 2] * r); }
  /** Nearest cell to a direction: walk downhill in distance. */
  cellAt(x: number, y: number, z: number, from = 0): number { const { pos, nbr } = this.p; let i = from, d = 9; for (;;) { let b = i; if (d === 9) d = (pos[i * 3] - x) ** 2 + (pos[i * 3 + 1] - y) ** 2 + (pos[i * 3 + 2] - z) ** 2; for (let q = 0; q < 6; q++) { const j = nbr[i * 6 + q]; if (j < 0) continue; const e = (pos[j * 3] - x) ** 2 + (pos[j * 3 + 1] - y) ** 2 + (pos[j * 3 + 2] - z) ** 2; if (e < d) { d = e; b = j; } } if (b === i) return i; i = b; } }
}

const SUN = { value: V(1, 0.4, 0.6) }, TIME = { value: 0 };
const terrainMat = (tint: THREE.DataTexture, w: number) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: { tint: { value: tint }, w: { value: w }, sun: SUN, time: TIME },
  vertexShader: `in float cell; uniform sampler2D tint; uniform int w; out vec4 vC; out vec3 vN; out vec3 vP; void main(){ int c=int(cell+.5); vC=texelFetch(tint,ivec2(c%w,c/w),0); vN=normal; vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`.replace('uniform int w', 'uniform float w').replace('c%w,c/w', 'c%int(w),c/int(w)'),
  fragmentShader: `in vec4 vC; in vec3 vN; in vec3 vP; uniform vec3 sun; uniform float time; out vec4 o;
  void main(){ vec3 up=normalize(vP), n=normalize(vN), v=normalize(cameraPosition-vP); float sea=step(length(vP),1.0006);
    float day=smoothstep(-.12,.22,dot(up,sun)); float wave=sin(dot(vP,vec3(61.,87.,43.))+time*.8)*sin(dot(vP,vec3(-49.,31.,77.))-time*.6);
    vec3 nn=normalize(n+sea*.035*wave*vec3(.6,.3,-.5)); float d=max(dot(nn,sun),0.);
    vec3 c=vC.rgb*(vec3(.13,.09,.16)+mix(vec3(.0),vec3(1.32,1.2,1.06)*d+vec3(.2,.2,.24),day));
    c+=sea*pow(max(dot(reflect(-sun,nn),v),0.),42.)*vec3(.5,.42,.3)*day; c+=(1.-day)*vC.a*vec3(1.6,.95,.36);
    float rim=pow(1.-max(dot(up,v),0.),3.5); c=mix(c,vec3(.98,.72,.55),rim*.42*day); o=vec4(c,1.); 
    #include <colorspace_fragment>
  }`.replace('#include <colorspace_fragment>', 'o=linearToOutputTexel(o);'),
});
const flat = (color: number | string, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide });
const dashMat = (speed: number, size: number) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: TIME, fade: { value: 1 } }, vertexShader: 'attribute vec4 ink; attribute float run; varying vec4 vI; varying float vR; void main(){vI=ink;vR=run;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec4 vI; varying float vR; uniform float time; uniform float fade; void main(){ float s=fract(vR*${size.toFixed(1)}-time*${speed.toFixed(2)}); if(s>.55)discard; gl_FragColor=vec4(vI.rgb,vI.a*fade); gl_FragColor=linearToOutputTexel(gl_FragColor);}` });

// ---------------------------------------------------------------- buildings: small paper-toy forms with baked wall and roof tones
export function solid(parts: [THREE.BufferGeometry, string][]): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], C: number[] = [];
  for (const [g0, h] of parts) { const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals(); const c = rgb(h); P.push(...(g.attributes.position.array as Float32Array)); N.push(...(g.attributes.normal.array as Float32Array)); for (let i = 0; i < g.attributes.position.count; i++) C.push(...c); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return o;
}
export const box = (w: number, h: number, d: number, x = 0, z = 0, y = 0) => new THREE.BoxGeometry(w, h, d).translate(x, h / 2 + y, z), cone = (r: number, h: number, y: number, s = 6) => new THREE.ConeGeometry(r, h, s).translate(0, h / 2 + y, 0), cyl = (a: number, b: number, h: number, y: number, s = 8, x = 0) => new THREE.CylinderGeometry(a, b, h, s).translate(x, h / 2 + y, 0);
export const gable = (w: number, h: number, d: number, y: number) => { const g = new THREE.CylinderGeometry(w * 0.58, w * 0.58, d, 3).rotateX(Math.PI / 2).rotateZ(Math.PI); g.scale(1.15, h / (w * 0.87), 1); return g.translate(0, y + h * 0.36, 0); };
/** Order matters: index = building type. Roofs are near-white so each civilization's colour shows. */
const TYPES = () => [
  solid([[cyl(0.42, 0.46, 0.4, 0, 7), '#b98f62'], [cone(0.68, 0.7, 0.36, 7), '#e9d9a8']]),
  solid([[box(0.8, 0.5, 1), '#efe2cc'], [gable(0.8, 0.5, 1.1, 0.5), '#ffffff']]),
  solid([[box(1, 0.7, 1), '#ead6b4'], [box(0.86, 0.1, 0.86, 0, 0, 0.7), '#ffffff'], [box(0.36, 0.34, 0.36, 0.24, 0.2, 0.7), '#dcc39b']]),
  solid([[box(1.9, 0.4, 1.9), '#e6cf9f'], [box(1.4, 0.4, 1.4, 0, 0, 0.4), '#f1dfb9'], [box(0.9, 0.4, 0.9, 0, 0, 0.8), '#e6cf9f'], [box(0.5, 0.45, 0.5, 0, 0, 1.2), '#ffffff']]),
  solid([[box(1.3, 0.7, 1.3), '#f3e8d8'], [new THREE.SphereGeometry(0.58, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.7, 0), '#ffffff'], [cyl(0.12, 0.15, 1.5, 0, 6, 0.75), '#f3e8d8'], [cone(0.16, 0.3, 0, 6).translate(0.75, 1.5, 0), '#ffffff']]),
  solid([[box(1, 1.1, 1.5), '#f0e4d4'], [gable(1, 0.7, 1.5, 1.1), '#ffffff'], [box(0.5, 2, 0.5, 0, 0.75), '#e8dac6'], [cone(0.42, 0.9, 2, 4).translate(0, 0, 0.75), '#ffffff']]),
  solid([[box(1.6, 0.7, 1), '#a9665a'], [gable(1, 0.35, 1.6, 0.7).rotateY(Math.PI / 2), '#cdb7b0'], [cyl(0.13, 0.17, 1.7, 0, 7, 0.55), '#7d4a45']]),
  solid([[box(0.8, 2.1, 0.8), '#d9d3d6'], [box(0.66, 0.16, 0.66, 0, 0, 2.1), '#ffffff']]),
  solid([[box(0.78, 3.4, 0.78), '#b7cfd8'], [box(0.5, 0.8, 0.5, 0, 0, 3.4), '#ffffff'], [cyl(0.03, 0.05, 0.8, 4.2, 5), '#ffffff']]),
];
let KIT: THREE.BufferGeometry[] | null = null;
/** Tokens for forces. White parts take the colour of their owner. */
const TOKENS = () => { const banner = solid([[box(0.06, 2.1, 0.06), '#6f4b34'], [new THREE.BoxGeometry(0.95, 0.6, 0.04).translate(0.5, 1.75, 0), '#ffffff'], [new THREE.BoxGeometry(0.95, 0.1, 0.05).translate(0.5, 1.42, 0), '#ffc54d']]); const man = (x: number, z: number): [THREE.BufferGeometry, string][] => [[cyl(0.1, 0.14, 0.42, 0, 6).translate(x, 0, z), '#ffffff'], [new THREE.IcosahedronGeometry(0.11, 0).translate(x, 0.52, z), '#d8a77c'], [box(0.03, 0.85, 0.03, x + 0.16, z), '#6f4b34']]; return { banner, army: solid([[cyl(0.62, 0.7, 0.1, 0, 10), '#fff6e6'], [box(0.06, 2.1, 0.06), '#6f4b34'], [new THREE.BoxGeometry(0.95, 0.6, 0.04).translate(0.5, 1.75, 0), '#ffffff'], [new THREE.BoxGeometry(0.95, 0.1, 0.05).translate(0.5, 1.42, 0), '#ffc54d'], ...man(-0.34, 0.2), ...man(0.3, 0.32), ...man(0.02, -0.36)]), ship: solid([[new THREE.ConeGeometry(0.42, 2, 6).rotateX(Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.16, 0.35), '#8a5a3a'], [box(0.62, 0.3, 1.2, 0, -0.35, 0.12), '#a97c50'], [box(0.07, 1.8, 0.07, 0, 0.1, 0.3), '#6f4b34'], [new THREE.CylinderGeometry(0.6, 0.6, 1.05, 10, 1, true, -0.9, 1.8).rotateY(0).scale(1, 1, 0.55).translate(0, 1.35, 0), '#ffffff'], [new THREE.BoxGeometry(0.4, 0.18, 0.03).translate(0.2, 2.15, 0.1), '#ffc54d']]) }; };
let TOK: ReturnType<typeof TOKENS> | null = null;
export const tokens = () => (TOK ??= TOKENS());
const RANK: Record<string, number> = { civ: 1e12, ore: 1e11, force: 1e10 };
const PIECES = new Map<string, THREE.BufferGeometry>(), SHAPE: Record<string, string> = { archers: 'walker', cavalry: 'u-cavalry', engines: 'u-engine', guns: 'u-gun', tanks: 'u-tank', planes: 'u-plane', flak: 'u-flak', missiles: 'u-missile', warships: 'u-warship' };
/** The playing piece for one kind of army. */
export function piece(kind: string): THREE.BufferGeometry { let g = PIECES.get(kind); if (!g) { g = model(SHAPE[kind], 0, 0, 0, '#ffffff'); PIECES.set(kind, g); } return g; }

export class GlobeWorld {
  scene = new THREE.Scene(); rel: Relief; tint: THREE.DataTexture; data: Uint8Array; view: View | null = null; layer: Layer = 'political'; el: HTMLElement; sel = { civ: -1, town: -1 };
  private border = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); private kit: THREE.InstancedMesh[]; private lanes: THREE.LineSegments; private fights: THREE.LineSegments; private ring: THREE.Mesh; private pings: { m: THREE.Mesh; t: number }[] = []; private clouds: THREE.InstancedMesh; private land: THREE.Mesh;
  private sun = new THREE.DirectionalLight('#fff0dc', 2.6); private labels = new Map<string, { e: HTMLElement; p: THREE.Vector3; size: number; kind: string }>(); private stampOwner = ''; private stampTown = '';
  private armies: THREE.InstancedMesh; private fleets: THREE.InstancedMesh; private traders: THREE.InstancedMesh; private runs: { p: THREE.Vector3[]; o: number; s: number }[] = []; private clock = 0; force = -1; private halo2: THREE.Mesh; /** a token beside the banner for the kinds that matter most in an army */ private kinds: THREE.InstancedMesh[]; private pins: THREE.InstancedMesh; private steps: THREE.InstancedMesh; private sorties: { a: THREE.Vector3; b: THREE.Vector3; to: number; t: number; m: THREE.Mesh; high: number; trail: THREE.Line }[] = [];
  constructor(rel: Relief, el: HTMLElement) {
    const TOK = tokens(), tm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), token = (g: THREE.BufferGeometry, n: number) => { const m = new THREE.InstancedMesh(g, tm, n); m.count = 0; m.frustumCulled = false; m.setColorAt(0, new THREE.Color(1, 1, 1)); return m; }; this.armies = token(TOK.army, 260); this.fleets = token(TOK.ship, 260); this.traders = token(TOK.ship, 70); this.halo2 = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.024, 36), flat('#ffc54d')); this.halo2.visible = false; this.kinds = UNITS.map(q => token(piece(q.key), 220)); this.pins = token(solid([[cyl(0.05, 0.05, 1.5, 0, 5), '#fff6e6'], [new THREE.IcosahedronGeometry(0.42, 1).translate(0, 1.75, 0), '#ffffff']]), 700); this.steps = token(solid([[new THREE.IcosahedronGeometry(0.3, 1), '#ffffff']]), 500); this.scene.add(this.steps, this.pins, this.armies, this.fleets, this.traders, this.halo2, ...this.kinds);
    this.rel = rel; this.el = el; const w = rel.tw; this.data = new Uint8Array(w * w * 4); this.tint = new THREE.DataTexture(this.data, w, w); this.tint.colorSpace = THREE.NoColorSpace; this.tint.needsUpdate = true;
    this.land = new THREE.Mesh(rel.geo, terrainMat(this.tint, w)); const rv = new THREE.Mesh(rel.rivers, flat('#58c1bd')); (rv.material as THREE.Material).polygonOffset = true;
    this.lanes = new THREE.LineSegments(new THREE.BufferGeometry(), dashMat(0.35, 26)); this.fights = new THREE.LineSegments(new THREE.BufferGeometry(), dashMat(0.9, 9));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.017, 0.0205, 40), flat('#fff4d8')); this.ring.visible = false;
    KIT ??= TYPES(); const mat = new THREE.MeshLambertMaterial({ vertexColors: true }); this.kit = KIT.map(g => { const m = new THREE.InstancedMesh(g, mat, 2600); m.count = 0; m.frustumCulled = false; m.setColorAt(0, new THREE.Color(1, 1, 1)); return m; });
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.085, 72, 48), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { sun: SUN }, vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 vP;uniform vec3 sun;void main(){vec3 v=normalize(cameraPosition-vP);float h=abs(dot(normalize(vP),v));float a=pow(smoothstep(0.,.39,h),2.6);float d=smoothstep(-.45,.6,dot(normalize(vP),sun));gl_FragColor=vec4(mix(vec3(.75,.3,.36),vec3(1.,.74,.6),d),a*(.08+.5*d));}' }));
    const puff = new THREE.IcosahedronGeometry(0.02, 1); puff.scale(1, 0.3, 1); this.clouds = new THREE.InstancedMesh(puff, new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#8d7f86', transparent: true, opacity: 0.8 }), 260); this.puffs();
    this.scene.add(this.land, rv, this.border, this.lanes, this.fights, this.ring, ...this.kit, halo, this.clouds, this.sun, new THREE.HemisphereLight('#ffefe2', '#8a5a72', 1.9));
  }
  private puffs() { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0); let k = 0, s = 7; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647); while (k < 256) { const y = R() * 1.5 - 0.75, a = R() * 6.283, w = Math.sqrt(1 - y * y), c = V(Math.cos(a) * w, y, Math.sin(a) * w); for (let j = 0; j < 4 && k < 256; j++, k++) { const d = c.clone().add(V((R() - 0.5) * 0.07, (R() - 0.5) * 0.025, (R() - 0.5) * 0.07)).normalize(); q.setFromUnitVectors(up, d); const z = 0.4 + R() * 0.85; m.compose(d.multiplyScalar(1.075 + R() * 0.004), q, V(z, z, z)); this.clouds.setMatrixAt(k, m); } } this.clouds.count = k; }

  update(v: View, force = false) {
    this.view = v; const a = v.owner; let h = v.civs.length; for (let i = 0; i < a.length; i += 1) h = (Math.imul(h, 31) + a[i]) | 0; const civOf = new Map(v.towns.map(t => [t.id, t.civ])); for (const t of v.towns) h = (Math.imul(h, 33) + t.civ) | 0;
    this.paint(civOf); const so = `${h}`; if (so !== this.stampOwner || force) { this.stampOwner = so; this.borders(civOf); }
    const st = v.towns.map(t => `${t.id}${t.civ}${this.tier(t)}`).join(); if (st !== this.stampTown || force) { this.stampTown = st; this.build(); }
    this.lines(); this.names(); this.musters(); this.select(this.sel.civ, this.sel.town);
  }
  /** Where a force stands between two cells. */
  spot(f: { cell: number; path: number[]; prog: number }) { const a = this.rel.at(f.cell, 0.004); if (f.path.length) a.lerp(this.rel.at(f.path[0], 0.004), Math.min(1, f.prog)); return a; }
  private musters() {
    const v = this.view!, g = v.game, up = V(0, 1, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m = new THREE.Matrix4(), c = new THREE.Color(), size = Math.sqrt(12.566 / this.rel.p.n), keep = new Set<string>(), nk = UNITS.map(() => 0); let na = 0, nf = 0; this.halo2.visible = false;
    const per = new Map<number, number>(); for (const f of g?.forces ?? []) { const at = this.spot(f), n = at.clone().normalize(), k = per.get(f.cell) ?? 0; per.set(f.cell, k + 1); if (k) at.addScaledVector(V(n.z, 0, -n.x).normalize(), size * 0.55 * k); q.setFromUnitVectors(up, n); let turn = 0.5; if (f.path.length) { const to = this.rel.at(f.path[0]).sub(this.rel.at(f.cell)), l = to.applyQuaternion(q.clone().invert()); turn = Math.atan2(l.x, l.z); } const sea = f.men < 1 || !this.rel.p.land[f.cell], s = size * (0.36 + 0.09 * Math.log10(1 + f.men / 2000 + f.ships)); c.set(HUES[v.civs[f.civ].hue]).lerp(new THREE.Color('#ffffff'), 0.1); m.compose(at, q.clone().multiply(q2.setFromAxisAngle(up, sea ? turn : 0.4)), V(s, s, s)); const mesh = sea ? this.fleets : this.armies, i = sea ? nf++ : na++; if (i < 260) { mesh.setMatrixAt(i, m); mesh.setColorAt(i, c); }
      if (f.u) { const top = UNITS.map((x, k) => ({ k, w: f.u![k] * (x.worth || x.sea * 0.4) })).filter(x => x.w > 0.12 * (f.men + 1) && x.k !== U.missiles).sort((x, y) => y.w - x.w).slice(0, 3), side = V(1, 0, 0).applyQuaternion(q), ahead = V(0, 0, 1).applyQuaternion(q); top.forEach(({ k }, i) => { if (nk[k] >= 220) return; const fly = k === U.planes, w = s * (k === U.warships ? 0.62 : 0.95), o = at.clone().addScaledVector(side, (i - (top.length - 1) / 2) * size * 0.42).addScaledVector(ahead, size * (fly ? 0.1 : 0.42)).addScaledVector(n, fly ? size * 0.75 : 0); m.compose(o, q.clone().multiply(q2.setFromAxisAngle(up, sea ? turn : 0.5)), V(w, w, w)); this.kinds[k].setMatrixAt(nk[k], m); this.kinds[k].setColorAt(nk[k]++, c); }); }
      const id = `f${f.id}`, txt = f.men >= 1 ? (f.men >= 1e6 ? `${(f.men / 1e6).toFixed(1)}M` : f.men >= 1000 ? `${Math.round(f.men / 1000)}k` : `${Math.round(f.men)}`) : `${Math.ceil(f.ships)}`; keep.add(id); let l = this.labels.get(id); if (!l) { const e = document.createElement('span'); e.className = 'tag force'; this.el.append(e); l = { e, p: at, size: f.men + f.ships * 1000, kind: 'force' }; this.labels.set(id, l); } l.e.textContent = txt; l.e.style.setProperty('--c', HUES[v.civs[f.civ].hue]); l.p = at.clone().addScaledVector(n, size * 1.15); l.size = f.men + f.ships * 1000; if (f.id === this.force) { this.halo2.visible = true; this.halo2.position.copy(at); this.halo2.quaternion.setFromUnitVectors(V(0, 0, 1), n); } }
    this.armies.count = Math.min(260, na); this.fleets.count = Math.min(260, nf); for (const x of [this.armies, this.fleets]) { x.instanceMatrix.needsUpdate = true; if (x.instanceColor) x.instanceColor.needsUpdate = true; } for (const [k, l] of this.labels) if (l.kind === 'force' && !keep.has(k)) { l.e.remove(); this.labels.delete(k); }
    this.kinds.forEach((x, k) => { x.count = nk[k]; x.instanceMatrix.needsUpdate = true; if (x.instanceColor) x.instanceColor.needsUpdate = true; });
    // merchantmen on the busiest sea lanes
    this.runs = v.routes.filter(r => r.sea && r.flow > 25).sort((x, y) => y.flow - x.flow).slice(0, 60).map(r => { const wet = r.path.filter(i => !this.rel.p.land[i]); return { p: wet.map(i => this.rel.at(i, 0.003)), o: ((r.a * 31 + r.b * 17) % 97) / 97, s: 0.5 / Math.max(3, wet.length) }; }).filter(r => r.p.length > 2);
  }
  private tier(t: Settlement) { return Math.round(3.2 * Math.log10(1 + (t.kids + t.adults + t.elders) * (1.1 - t.farm) / 60)) + 100 * (this.view!.civs[t.civ].era) + (t.wonders ? 5000 * t.wonders : 0); }

  paint(civOf = new Map(this.view!.towns.map(t => [t.id, t.civ]))) {
    const v = this.view!, p = this.rel.p, L = this.layer, d = this.data, town = new Map(v.towns.map(t => [t.id, t])), def = LAYERS.find(l => l.key === L)!, ramp = def.ramp?.map(x => rgb(x!));
    const at = (t: number) => { t = cl(t); return ramp!.length === 3 ? (t < 0.5 ? mix(ramp![0], ramp![1], t * 2) : mix(ramp![1], ramp![2], t * 2 - 1)) : mix(ramp![0], ramp![1], t); };
    for (let i = 0; i < p.n; i++) {
      const o = v.owner[i], t = o >= 0 ? town.get(o) : undefined; let c: readonly number[] = bioRgb[p.biome[i]], lamp = 0;
      if (!p.land[i]) { if (p.biome[i] !== B.ICE) c = mix(bioRgb[1], bioRgb[0], cl(-p.elev[i] * 2.6)); }
      else {
        const j = ((i * 2654435761) >>> 0) / 4294967296; c = mix(c, [0, 0, 0], (j - 0.5) * 0.16 + 0.02);
        if (t) {
          const pop = t.kids + t.adults + t.elders, cleared = p.wood[i] > 0.06 ? 1 - v.wood[i] / p.wood[i] : 0.35, near = i === t.cell ? 1 : 0.55, civ = v.civs[t.civ];
          c = mix(c, FARM, cl(p.fert[i] * 1.1) * cl(0.15 + t.density * 0.55) * (0.25 + 0.75 * cleared)); if (civ.era >= 6) c = mix(c, CITY, cl((1 - t.farm) * near * 0.32 * Math.log10(1 + pop / 1e5))); c = mix(c, SOOT, v.dirt[i] * 0.4);
          lamp = cl((0.05 + 0.13 * civ.era + (civ.tech[43] ? 0.25 : 0)) * near * Math.log10(1 + pop * (1 - t.farm) / 1500) * 0.42);
        }
        if (L === 'political') { if (t) c = mix(c, hueRgb[v.civs[t.civ].hue], i === t.cell ? 0.5 : 0.6); }
        else if (L === 'faith') c = t ? mix(hueRgb[(t.faith * 7 + 3) % 24], [0, 0, 0], v.faiths[t.faith]?.folk ? 0.55 : 0) : mix(c, [0.09, 0.05, 0.07], 0.75);
        else if (L === 'trade') c = mix(c, t ? hueRgb[v.civs[t.civ].hue] : [0.09, 0.05, 0.07], t ? 0.25 : 0.5).map(x => x * 0.55); else if (L === 'ores') { const q = ORE.get(v.dep[i]); c = q ? mix(q.c, [1, 1, 1], 0.12) : mix(mix(c, [0.09, 0.05, 0.07], 0.55), t ? hueRgb[v.civs[t.civ].hue] : [0.09, 0.05, 0.07], t ? 0.14 : 0.4); } else if (L !== 'terrain') {
          const dim = mix(c, [0.09, 0.05, 0.07], 0.78);
          if (L === 'rain') c = at(p.rain[i] / 2400); else if (L === 'heat') c = at((p.temp[i] + v.warm + 14) / 46); else if (L === 'soil') c = at((v.soil[i] - 0.35) / 0.65); else if (L === 'forest') c = p.wood[i] > 0.1 ? at(1 - v.wood[i] / p.wood[i]) : dim; else if (L === 'dirt') c = at(v.dirt[i] * 1.4);
          else if (!t) c = dim; else if (L === 'people') c = at(Math.log10(1 + (t.kids + t.adults + t.elders) / t.cells.length) / 6.4); else if (L === 'wealth') c = at(Math.log10(Math.max(1, t.wage)) / 2.1); else if (L === 'happy') c = at((t.happy - 20) / 60);
        }
        void civOf;
      }
      const g = i * 4; d[g] = cl(c[0]) * 255; d[g + 1] = cl(c[1]) * 255; d[g + 2] = cl(c[2]) * 255; d[g + 3] = lamp * 255;
    }
    this.tint.needsUpdate = true;
  }
  private borders(civOf: Map<number, number>) {
    const v = this.view!, P: number[] = [], C: number[] = [], R = this.rel;
    for (let i = 0; i < R.p.n; i++) { const o = v.owner[i]; if (o < 0) continue; const c = civOf.get(o); if (c === undefined) continue; const k = hueRgb[v.civs[c].hue], n = R.ring[i].length; R.ring[i].forEach((j, q) => { const u = v.owner[j]; if (u >= 0 && civOf.get(u) === c) return; const a = R.rim(i, q, 0.66, 0.0012), b = R.rim(i, (q + 1) % n, 0.66, 0.0012), e = R.rim(i, q, 0.85, 0.0012), f = R.rim(i, (q + 1) % n, 0.85, 0.0012); for (const p of [a, b, e, e, b, f]) { P.push(p[0], p[1], p[2]); C.push(k[0], k[1], k[2]); } }); }
    this.border.geometry.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); this.border.geometry = g;
  }
  private build() {
    const v = this.view!, R = this.rel, m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), up = V(0, 1, 0), n = this.kit.map(() => 0), col = new THREE.Color(), white = new THREE.Color('#fff6e8'), cell = Math.sqrt(12.566 / R.p.n);
    const put = (k: number, at: THREE.Vector3, s: number, sy: number, spin: number, c: THREE.Color) => { if (n[k] >= 2600) return; q.setFromUnitVectors(up, at.clone().normalize()); q2.setFromAxisAngle(up, spin); m.compose(at, q.multiply(q2), V(s, s * sy, s)); this.kit[k].setMatrixAt(n[k], m); this.kit[k].setColorAt(n[k]++, c); };
    for (const t of v.towns) {
      const c = v.civs[t.civ], pop = t.kids + t.adults + t.elders, urb = pop * (1.1 - t.farm), num = Math.max(1, Math.min(22, Math.round(2.6 * Math.log10(1 + urb / 90)))), era = c.era, at = R.at(t.cell), nrm = at.clone().normalize(), e = V(0, 1, 0).cross(nrm).normalize(), f = nrm.clone().cross(e), style = c.lang % 3, hue = col.set(HUES[c.hue]).lerp(white, 0.12).clone(), dull = hue.clone().lerp(white, 0.55);
      const base = cell * 0.142, big = t.id === c.capital;
      for (let k = 0; k < num; k++) {
        const r = cell * 0.43 * Math.sqrt((k + 0.4) / 22) * (num < 5 ? 1.5 : 1), a = k * 2.39996 + t.look, w = at.clone().addScaledVector(e, Math.cos(a) * r).addScaledVector(f, Math.sin(a) * r).setLength(at.length() - 0.0006), z = ((t.look * (k + 3) * 7919) % 1000) / 1000;
        let kind = era < 1 ? 0 : era === 1 ? (z < 0.6 ? 0 : 2) : style === 1 ? 2 : 1, s = base * (0.75 + 0.35 * z), sy = 1;
        if (k === 0 && era >= 1) { kind = era >= 7 ? (big ? 8 : 7) : era <= 2 ? 3 : style === 0 ? 5 : style === 1 ? 4 : c.cult[2] > 0 ? 3 : 5; s = base * (big ? 1.25 : 0.9); }
        else if (era >= 7 && k < num * 0.45) { kind = z > 0.45 ? 8 : 7; s = base * 0.85; sy = 0.55 + z * (big ? 1.2 : 0.7); } else if (era >= 6 && z > 0.62) { kind = 6; s = base * 0.85; } else if (era >= 5 && z > 0.8) { kind = 7; s = base * 0.8; sy = 0.6; }
        put(kind, w, s, sy, a * 3, kind === 0 ? dull : hue);
      }
      for (let k = 0; k < Math.min(3, t.wonders); k++) { const a = k * 2.1 + t.look + 1, w = at.clone().addScaledVector(e, Math.cos(a) * cell * 0.33).addScaledVector(f, Math.sin(a) * cell * 0.33).setLength(at.length() - 0.0004); put([3, 4, 5][(t.look + k) % 3], w, base * 1.55, 1.25, a, white); }
    }
    this.kit.forEach((k, i) => { k.count = n[i]; k.instanceMatrix.needsUpdate = true; if (k.instanceColor) k.instanceColor.needsUpdate = true; });
  }
  private lines() {
    const v = this.view!, R = this.rel, P: number[] = [], C: number[] = [], U: number[] = [], sea = rgb('#fff1c9'), dry = rgb('#ffd27a');
    for (const r of v.routes) { const all = this.layer === 'trade', a = cl(Math.log10(1 + r.flow / 8) / 4.6) * (all ? 1 : 0.5); if (a < (all ? 0.04 : 0.28)) continue; const c = r.sea ? sea : dry; for (let k = 1; k < r.path.length; k++) { const x = R.at(r.path[k - 1], 0.0035), y = R.at(r.path[k], 0.0035); P.push(x.x, x.y, x.z, y.x, y.y, y.z); U.push((k - 1) * 0.12, k * 0.12); C.push(...c, a, ...c, a); } }
    const put = (l: THREE.LineSegments, P: number[], C: number[], U: number[]) => { l.geometry.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('ink', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('run', new THREE.Float32BufferAttribute(U, 1)); l.geometry = g; l.frustumCulled = false; };
    put(this.lanes, P, C, U); const Q: number[] = [], D: number[] = [], W: number[] = [], hot = rgb('#ff5136'), at = new Map(v.towns.map(t => [t.id, t.cell]));
    for (const r of v.rels) { if (!r.war) continue; const a = at.get(v.civs[r.a].capital), b = at.get(v.civs[r.b].capital); if (a === undefined || b === undefined) continue; const x = R.at(a).normalize(), y = R.at(b).normalize(), arc = x.angleTo(y); for (let off = 0; off < 3; off++) for (let k = 0; k < 28; k++) for (const s of [k / 28, (k + 1) / 28]) { const d = x.clone().lerp(y, s).normalize().multiplyScalar(1.012 + off * 0.0012 + Math.sin(s * Math.PI) * (0.03 + arc * 0.16)); Q.push(d.x, d.y, d.z); D.push(...hot, 0.95); W.push(s * Math.max(0.3, arc)); } }
    put(this.fights, Q, D, W);
  }
  private names() {
    const v = this.view!, seen = new Set<string>(), R = this.rel, set = (id: string, txt: string, p: THREE.Vector3, size: number, kind: string, hue?: string) => { seen.add(id); let l = this.labels.get(id); if (!l) { const e = document.createElement('span'); e.className = `tag ${kind}`; this.el.append(e); l = { e, p, size, kind }; this.labels.set(id, l); } if (l.e.textContent !== txt) l.e.textContent = txt; l.p = p; l.size = size; if (hue) l.e.style.setProperty('--c', hue); };
    // a country's name goes in the middle of its main land, so a far-off province cannot drag it out to sea
    const of = new Map<number, { p: THREE.Vector3; n: number }[]>(), mid = new Map<number, [THREE.Vector3, number]>(); for (const t of v.towns) { const l = of.get(t.civ), o = { p: R.at(t.cell).normalize(), n: t.cells.length }; if (l) l.push(o); else of.set(t.civ, [o]); }
    for (const [id, l] of of) { let best = l[0], low = Infinity; for (const a of l) { let d = 0; for (const b of l) d += b.n * a.p.distanceTo(b.p); if (d < low) { low = d; best = a; } } const sum = V(0, 0, 0); let n = 0; for (const b of l) { n += b.n; if (b.p.distanceTo(best.p) < 0.4) sum.addScaledVector(b.p, b.n); } mid.set(id, [sum, n]); }
    for (const [id, [p, n]] of mid) { const c = v.civs[id]; set(`c${id}`, c.name, p.normalize().multiplyScalar(1.03), n, 'civ', HUES[c.hue]); }
    for (const t of v.towns) set(`t${t.id}`, t.name, R.at(t.cell, 0.012), (t.kids + t.adults + t.elders) * (1.1 - t.farm) * (v.civs[t.civ].capital === t.id ? 8 : 1), v.civs[t.civ].capital === t.id ? 'town cap' : 'town');
    { // the way ahead of my own armies, and of enemies who are coming for my towns
      const m = new THREE.Matrix4(), c = new THREE.Color(), q = new THREE.Quaternion(), z = Math.sqrt(12.566 / R.p.n) * 0.42, me = v.game?.me, bad = new Set(me?.threats.map(t => t.force)); let n = 0; for (const f of me ? v.game!.forces : []) { const foe = bad.has(f.id); if (!f.path.length || (f.civ !== me!.civ && !foe)) continue; f.path.forEach((i, k) => { if (n >= 500) return; const w = z * (k === f.path.length - 1 ? 1.9 : 1); m.compose(R.at(i, 0.006), q, V(w, w, w)); this.steps.setMatrixAt(n, m); this.steps.setColorAt(n++, c.set(foe ? '#ff5a3c' : '#fff1d0')); }); } this.steps.count = n; this.steps.instanceMatrix.needsUpdate = true; if (this.steps.instanceColor) this.steps.instanceColor.needsUpdate = true;
    }
    { // a pin and a word on every field, on the map of resources
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), c = new THREE.Color(), z = Math.sqrt(12.566 / R.p.n) * 0.66; let n = 0; if (this.layer === 'ores') for (let i = 0; i < R.p.n && n < 700; i++) { const o = ORE.get(v.dep[i]); if (!o || !R.p.land[i]) continue; const at = R.at(i, 0.001); m.compose(at, q.setFromUnitVectors(up, at.clone().normalize()), V(z, z, z)); this.pins.setMatrixAt(n, m); this.pins.setColorAt(n++, c.set(o.color)); set(`o${i}`, o.name, at.clone().multiplyScalar(1 + z * 1.1), 5e5 - RES.indexOf(o as never), 'ore', o.color); } this.pins.count = n; this.pins.instanceMatrix.needsUpdate = true; if (this.pins.instanceColor) this.pins.instanceColor.needsUpdate = true;
    }
    for (const [k, l] of this.labels) if (l.kind !== 'force' && !seen.has(k)) { l.e.remove(); this.labels.delete(k); }
  }
  select(civ: number, town: number) { this.sel = { civ, town }; const t = this.view?.towns.find(x => x.id === town); this.ring.visible = !!t; if (t) { const p = this.rel.at(t.cell, 0.004); this.ring.position.copy(p); this.ring.quaternion.setFromUnitVectors(V(0, 0, 1), p.normalize()); } }
  /** Planes or missiles on their way from one cell to another. */
  sortie(from: number, to: number, rocket: boolean, civ: number, still: boolean) { if (still || this.sorties.length > 24) { this.ping(to, '#ff6b4a'); return; } const m = new THREE.Mesh(piece(rocket ? 'missiles' : 'planes'), new THREE.MeshLambertMaterial({ vertexColors: true, color: rocket ? '#ffffff' : HUES[this.view?.civs[civ]?.hue ?? 0] })); const z = Math.sqrt(12.566 / this.rel.p.n) * (rocket ? 1.5 : 1.15); m.scale.set(z, z, z); const a = this.rel.at(from).normalize(), b = this.rel.at(to).normalize(); const high = (rocket ? 0.22 : 0.09) * Math.min(1, a.distanceTo(b) * 3) + 0.02, P: THREE.Vector3[] = []; for (let k = 0; k <= 40; k++) P.push(this.arc(a, b, high, k / 40)); const trail = new THREE.Line(new THREE.BufferGeometry().setFromPoints(P), new THREE.LineBasicMaterial({ color: rocket ? '#ff7a3a' : '#fff2c8', transparent: true, opacity: 0.9 })); trail.geometry.setDrawRange(0, 1); this.scene.add(m, trail); this.sorties.push({ a, b, to, t: 0, m, high, trail }); }
  private arc(a: THREE.Vector3, b: THREE.Vector3, high: number, t: number) { const w = Math.min(1, Math.max(0, t)); return a.clone().lerp(b, w).normalize().multiplyScalar(1.014 + high * Math.sin(Math.PI * w)); }
  private flights(dt: number) { for (const s of [...this.sorties]) { s.t += dt / (0.9 + s.a.distanceTo(s.b) * 3); const at = (t: number) => this.arc(s.a, s.b, s.high, t); s.trail.geometry.setDrawRange(0, 1 + Math.floor(Math.min(1, s.t) * 40)); if (s.t >= 1) { this.scene.remove(s.m, s.trail); (s.m.material as THREE.Material).dispose(); s.trail.geometry.dispose(); (s.trail.material as THREE.Material).dispose(); this.sorties.splice(this.sorties.indexOf(s), 1); this.ping(s.to, '#ff6b4a'); this.ping(s.to, '#ffc54d'); continue; } const p = at(s.t); s.m.position.copy(p); s.m.up.copy(p.clone().normalize()); s.m.lookAt(at(s.t + 0.03)); } }
  ping(cell: number, color: string) { const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 36), flat(color, 0.9)), p = this.rel.at(cell, 0.006); m.position.copy(p); m.quaternion.setFromUnitVectors(V(0, 0, 1), p.clone().normalize()); this.scene.add(m); this.pings.push({ m, t: 0 }); if (this.pings.length > 14) { const o = this.pings.shift()!; this.scene.remove(o.m); o.m.geometry.dispose(); } }
  /** Position labels, hide those behind the globe or colliding. */
  /** Places on screen that labels must leave free: middle x, middle y, half width, half height. */ blocks: number[][] = [];
  frame(cam: THREE.PerspectiveCamera, w: number, h: number, x0: number, dt: number, alt: number, still: boolean) {
    this.sun.position.copy(SUN.value).multiplyScalar(4); if (!still) this.clouds.rotation.y += dt * 0.006; this.clouds.visible = alt > 0.55 && this.layer !== 'rain'; (this.clouds.material as THREE.MeshLambertMaterial).opacity = cl((alt - 0.55) * 1.6) * 0.86;
    for (const p of [...this.pings]) { p.t += dt; const s = 0.006 + p.t * 0.035; p.m.scale.set(s, s, s); (p.m.material as THREE.MeshBasicMaterial).opacity = cl(1.3 - p.t * 0.75); if (p.t > 1.8) { this.scene.remove(p.m); p.m.geometry.dispose(); this.pings.splice(this.pings.indexOf(p), 1); } }
    if (this.sorties.length) this.flights(dt); if (!still) this.clock += dt; { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qt = new THREE.Quaternion(), up = V(0, 1, 0), z = Math.sqrt(12.566 / this.rel.p.n) * 0.16; let n = 0; if (alt < 2.6) for (const r of this.runs) { const u = (r.o + this.clock * r.s) % 1, back = u > 0.5, w = (back ? 2 - 2 * u : 2 * u) * (r.p.length - 1), k = Math.min(r.p.length - 2, Math.floor(w)), at = r.p[k].clone().lerp(r.p[k + 1], w - k), nn = at.clone().normalize(), d = r.p[k + 1].clone().sub(r.p[k]).multiplyScalar(back ? -1 : 1); q.setFromUnitVectors(up, nn); const l = d.applyQuaternion(q.clone().invert()); m.compose(at, q.clone().multiply(qt.setFromAxisAngle(up, Math.atan2(l.x, l.z))), V(z, z, z)); this.traders.setMatrixAt(n++, m); } this.traders.count = n; this.traders.instanceMatrix.needsUpdate = true; }
    const boxes: number[][] = this.blocks.map(b => [b[0] - x0, b[1], b[2], b[3]]), cp = cam.position, q = V(0, 0, 0), all = [...this.labels.values()].sort((a, b) => (RANK[a.kind] ?? 0) + a.size < (RANK[b.kind] ?? 0) + b.size ? 1 : -1), cap = (w < 520 ? 14 : 34) * (this.layer === 'ores' ? 2 : 1); let shown = 0;
    for (const l of all) {
      const civ = l.kind === 'civ', big = l.kind === 'ore' ? alt < 2.2 : l.kind === 'force' ? this.layer !== 'ores' && (alt < 2.1 || l.size > 30000) : l.kind === 'force' ? alt < 2.1 || l.size > 30000 : civ ? alt > 0.42 && l.size * (2.2 / alt) > 3 : l.kind === 'town' ? alt < (this.layer === 'ores' ? 0.35 : 0.8) : alt < 1.7; q.copy(l.p); const face = q.clone().normalize().dot(cp.clone().sub(q).normalize()); let ok = big && face > 0.18 && shown < cap;
      if (ok) { q.project(cam); const px = (q.x * 0.5 + 0.5) * w, py = (-q.y * 0.5 + 0.5) * h, fs = l.kind === 'force' || l.kind === 'ore' ? 13 : civ ? Math.min(30, 13 + Math.sqrt(l.size) * 1.9 / Math.max(0.8, alt)) : l.kind === 'town' ? 13 : 14, tw = (l.e.textContent!.length * fs * 0.56) / 2 + 4, th = fs * 0.62, y = civ ? py : l.kind === 'force' || l.kind === 'ore' ? py - 9 : py + 15; ok = px > tw - 6 && px < w - tw + 6 && py > 4 && py < h - 4 && !boxes.some(b => Math.abs(b[0] - px) < b[2] + tw && Math.abs(b[1] - y) < b[3] + th); if (ok) { boxes.push([px, y, tw, th]); shown++; l.e.style.transform = `translate(${(px + x0).toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`; l.e.style.fontSize = `${fs.toFixed(1)}px`; } }
      l.e.classList.toggle('on', ok);
    }
  }
  setLanes(f: number) { (this.lanes.material as THREE.ShaderMaterial).uniforms.fade.value = f; this.lanes.visible = f > 0; }
  dispose() { for (const l of this.labels.values()) l.e.remove(); this.tint.dispose(); this.border.geometry.dispose(); this.lanes.geometry.dispose(); this.fights.geometry.dispose(); }
}

/** One canvas, one camera, one or two worlds. */
export class Stage {
  r: THREE.WebGLRenderer; cam = new THREE.PerspectiveCamera(34, 1, 0.01, 20); lon = 0.4; lat = 0.35; alt = 2.8; private to: { lon: number; lat: number; alt: number } | null = null; private vel = [0, 0]; worlds: GlobeWorld[] = []; /** true while the street view owns the canvas */ off = false; onPick: (cell: number, world: number) => void = () => {}; /** the player keeps zooming in at the lowest height */ onDive: (cell: number, world: number) => void = () => {}; private push = 0; onHover: (cell: number, world: number, x: number, y: number) => void = () => {}; pad = { r: 0, b: 0, t: 0, l: 0 }; private w = 1; private h = 1; private last = 0; private cv: HTMLCanvasElement; still = matchMedia('(prefers-reduced-motion: reduce)').matches; spin = 0;
  constructor(cv: HTMLCanvasElement) {
    this.cv = cv; this.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' }); this.r.setPixelRatio(Math.min(2, devicePixelRatio)); this.r.setClearColor(0, 0); this.r.autoClear = false; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.shadowMap.autoUpdate = false;
    const pts = new Map<number, [number, number]>(); let moved = 0, pinch = 0; const at = (e: PointerEvent): [number, number] => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    cv.addEventListener('pointerdown', e => { if (this.off) return; cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e)); moved = 0; this.vel = [0, 0]; this.to = null; this.spin = 0; });
    cv.addEventListener('pointermove', e => { if (this.off) return; const p = pts.get(e.pointerId), q = at(e); if (!p) { const [c, k] = this.cell(q[0], q[1]); this.onHover(c, k, q[0], q[1]); return; } const dx = q[0] - p[0], dy = q[1] - p[1]; pts.set(e.pointerId, q); moved += Math.abs(dx) + Math.abs(dy); if (pts.size === 1) { const s = 0.0021 * this.alt; this.vel = [-dx * s / Math.max(0.3, Math.cos(this.lat)), dy * s]; this.lon += this.vel[0]; this.lat += this.vel[1]; } else { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.alt *= pinch / Math.max(20, d); pinch = d; } this.clampView(); });
    const up = (e: PointerEvent) => { if (this.off) { pts.clear(); return; } const p = pts.get(e.pointerId); pts.delete(e.pointerId); pinch = 0; if (p && moved < 6 && e.type === 'pointerup') { const [c, k] = this.cell(p[0], p[1]); this.onPick(c, k); } }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', () => this.onHover(-1, 0, 0, 0));
    cv.addEventListener('wheel', e => { if (this.off) return; e.preventDefault(); if (e.deltaY < 0 && this.alt < 0.162) { this.push -= e.deltaY; if (this.push > 260) { this.push = 0; const a = this.area(0); this.onDive(...this.cell(a.x + a.w / 2, a.y + a.h / 2)); return; } } else this.push = 0; this.alt *= Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022); this.to = null; this.clampView(); }, { passive: false });
    cv.addEventListener('keydown', e => { if (this.off) return; const s = 0.12 * this.alt, k: Record<string, () => void> = { ArrowLeft: () => (this.lon -= s), ArrowRight: () => (this.lon += s), ArrowUp: () => (this.lat += s), ArrowDown: () => (this.lat -= s), '+': () => (this.alt *= 0.85), '=': () => (this.alt *= 0.85), '-': () => (this.alt *= 1.18) }; if (k[e.key]) { e.preventDefault(); this.to = null; k[e.key](); this.clampView(); } });
  }
  zoom(f: number) { this.fly(undefined, this.alt * f); }
  private clampView() { this.lat = Math.max(-1.45, Math.min(1.45, this.lat)); this.alt = Math.max(0.16, Math.min(4.6, this.alt)); }
  fly(cell?: number, alt?: number, R = this.worlds[0]?.rel) { const p = R?.p.pos; let lon = this.lon, lat = this.lat; if (cell !== undefined && p) { lat = Math.asin(p[cell * 3 + 1]); lon = Math.atan2(p[cell * 3], p[cell * 3 + 2]); while (lon - this.lon > Math.PI) lon -= 2 * Math.PI; while (lon - this.lon < -Math.PI) lon += 2 * Math.PI; } this.to = { lon, lat, alt: Math.max(0.16, Math.min(4.6, alt ?? this.alt)) }; this.spin = 0; if (this.still) { Object.assign(this, this.to); this.to = null; } }
  /** Be above a cell at once, then rise from there. */
  surface(cell: number, from: number, to: number) { const s = this.still; this.still = true; this.fly(cell, from); this.still = s; this.vel = [0, 0]; this.fly(cell, to); }
  resize(w: number, h: number) { if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.r.setSize(w, h, false); }
  /** Screen area left free by panels, split when two worlds are shown. */
  private area(k: number) { const W = this.w - this.pad.l - this.pad.r, H = this.h - this.pad.t - this.pad.b, n = Math.max(1, this.worlds.length), tall = n > 1 && W < H * 0.9; return tall ? { x: this.pad.l, y: this.pad.t + (H / n) * k, w: W, h: H / n } : { x: this.pad.l + (W / n) * k, y: this.pad.t, w: W / n, h: H }; }
  private aim(w: number, h: number) {
    const P = V(Math.sin(this.lon) * Math.cos(this.lat), Math.sin(this.lat), Math.cos(this.lon) * Math.cos(this.lat)), E = V(Math.cos(this.lon), 0, -Math.sin(this.lon)), N = P.clone().cross(E), t = cl((1.25 - this.alt) / 1.05), a = t * t * (3 - 2 * t) * 0.98, fit = Math.max(1, 1.22 / Math.min(1.4, w / h)), d = this.alt * (1 + (fit - 1) * cl(this.alt)) ;
    const f = P.clone().multiplyScalar(cl(1 - this.alt * 0.55) * 1.01), pos = P.clone().multiplyScalar(1.01).addScaledVector(P, d * Math.cos(a)).addScaledVector(N, -d * Math.sin(a)); this.cam.position.copy(pos); this.cam.up.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(P, Math.sin(a)); this.cam.lookAt(this.alt < 1.25 ? P.clone().multiplyScalar(1.005).lerp(f, cl(this.alt - 0.6)) : f); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    SUN.value.copy(P).addScaledVector(E, -0.72).addScaledVector(N, 0.5).normalize();
  }
  private cell(x: number, y: number): [number, number] {
    for (let k = 0; k < this.worlds.length; k++) { const a = this.area(k); if (x < a.x || x > a.x + a.w || y < a.y || y > a.y + a.h) continue; this.aim(a.w, a.h); const d = V(((x - a.x) / a.w) * 2 - 1, 1 - ((y - a.y) / a.h) * 2, 0.5).unproject(this.cam).sub(this.cam.position).normalize(), o = this.cam.position, b = o.dot(d), c = o.dot(o) - 1.012, q = b * b - c; if (q < 0) return [-1, k]; const p = o.clone().addScaledVector(d, -b - Math.sqrt(q)).normalize(); return [this.worlds[k].rel.cellAt(p.x, p.y, p.z), k]; } return [-1, 0];
  }
  draw(now: number) {
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; TIME.value = this.still ? 0 : now / 1000;
    if (this.to) { const k = 1 - Math.exp(-dt * 4.5); this.lon += (this.to.lon - this.lon) * k; this.lat += (this.to.lat - this.lat) * k; this.alt += (this.to.alt - this.alt) * k; if (Math.abs(this.to.lon - this.lon) + Math.abs(this.to.lat - this.lat) + Math.abs(this.to.alt - this.alt) < 0.002) this.to = null; } else { this.lon += this.vel[0]; this.lat += this.vel[1]; const f = Math.exp(-dt * 5); this.vel = [this.vel[0] * f, this.vel[1] * f]; if (Math.abs(this.vel[0]) < 1e-6) this.vel = [0, 0]; if (!this.still) this.lon += this.spin * dt; this.clampView(); }
    this.r.clear(); // each view's frustum clips it, so no scissor is needed
    this.worlds.forEach((g, k) => { const a = this.area(k); if (a.w < 10 || a.h < 10) return; this.aim(a.w, a.h); const y = this.h - a.y - a.h; this.r.setViewport(a.x, y, a.w, a.h); this.r.render(g.scene, this.cam); g.el.style.transform = `translateY(${a.y}px)`; g.frame(this.cam, a.w, a.h, a.x, dt, this.alt, this.still); });
  }
  /** The middle of the free part of the map, in pixels of the canvas, and the cell that lies there. */
  centre(): [number, number] { const a = this.area(0); return [a.x + a.w / 2, a.y + a.h / 2]; }
  middle(): number { const [x, y] = this.centre(); return this.cell(x, y)[0]; }
  split() { return this.worlds.map((_, k) => this.area(k)); }
}
export { D };
