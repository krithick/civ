/**
 * Deterministic math.
 *
 * ECMAScript leaves Math.exp, Math.pow, Math.sin and friends "implementation
 * approximated", so two browsers may disagree in the last bit. Over thousands of
 * simulated years that is enough to give two people different histories from one
 * seed. Everything here uses only + - * / and bit casts, which IEEE 754 fixes.
 * The engine must not call the approximated Math functions (a test enforces it).
 */
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const LITTLE = (() => { f64[0] = 1; return u32[1] === 0x3ff00000; })();
const HI = LITTLE ? 1 : 0, LO = LITTLE ? 0 : 1;
const LN2 = 0.6931471805599453, TAU = 6.283185307179586, PI = 3.141592653589793;

function pow2(k: number): number {
  if (k > 1023) return Infinity;
  if (k < -1022) return 0;
  u32[HI] = (k + 1023) << 20; u32[LO] = 0;
  return f64[0];
}

export function exp(x: number): number {
  if (x > 709) return Infinity;
  if (x < -708) return 0;
  const k = Math.floor(x / LN2 + 0.5), r = x - k * LN2;
  let s = 1;
  for (let i = 13; i > 0; i--) s = 1 + (s * r) / i;
  return s * pow2(k);
}

export function log(x: number): number {
  if (x <= 0) return -Infinity;
  f64[0] = x;
  let e = ((u32[HI] >>> 20) & 0x7ff) - 1023;
  u32[HI] = (u32[HI] & 0xfffff) | 0x3ff00000;
  let m = f64[0];
  if (m > 1.4142135623730951) { m *= 0.5; e++; }
  const t = (m - 1) / (m + 1), t2 = t * t;
  let s = 0;
  for (let i = 19; i > 0; i -= 2) s = s * t2 + 1 / i;
  return 2 * t * s + e * LN2;
}

export const pow = (a: number, b: number): number => (a <= 0 ? 0 : exp(b * log(a)));
export const sqrt = Math.sqrt; // correctly rounded on every engine we target

export function sin(x: number): number {
  x -= Math.floor((x + PI) / TAU) * TAU;
  if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x;
  const x2 = x * x;
  let s = 1;
  for (let i = 17; i > 1; i -= 2) s = 1 - (s * x2) / (i * (i - 1));
  return x * s;
}
export const cos = (x: number): number => sin(x + PI / 2);

/** Arc tangent from basic arithmetic: shrink the angle twice, then sum the series. */
export function atan(x: number): number { if (x < 0) return -atan(-x); if (x > 1) return PI / 2 - atan(1 / x); const h = x / (1 + sqrt(1 + x * x)), q = h / (1 + sqrt(1 + h * h)), s = q * q; let t = 0; for (let k = 21; k >= 1; k -= 2) t = 1 / k - s * t; return 4 * q * t; }
export const clamp = (x: number, lo = 0, hi = 1): number => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Smooth 0..1 squash centred on `mid`. */
export const sigmoid = (x: number, mid = 0, width = 1): number => 1 / (1 + exp(-(x - mid) / width));

// ---------------------------------------------------------------- randomness

/** Stateless 32-bit hash of up to five integers. */
export function hash(a: number, b = 0, c = 0, d = 0, e = 0): number {
  let h = 0x9e3779b9 ^ a;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) + b | 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) + c | 0;
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f) + d | 0;
  h = Math.imul(h ^ (h >>> 15), 0x165667b1) + e | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
export const unit = (a: number, b = 0, c = 0, d = 0, e = 0): number => hash(a, b, c, d, e) / 4294967296;

export function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Sequential generator, used only while a planet is being built. */
export class Rng {
  s: number; k = 0;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number { return unit(this.s, ++this.k); }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(n: number): number { return Math.floor(this.next() * n); }
  /** Uniform point on the unit sphere (rejection, so no trigonometry). */
  dir(): [number, number, number] {
    for (;;) {
      const x = this.range(-1, 1), y = this.range(-1, 1), z = this.range(-1, 1), l = x * x + y * y + z * z;
      if (l > 1e-4 && l <= 1) { const m = 1 / sqrt(l); return [x * m, y * m, z * m]; }
    }
  }
}

// --------------------------------------------------------------------- noise

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
function grad(h: number, x: number, y: number, z: number): number {
  const g = h & 15, u = g < 8 ? x : y, v = g < 4 ? y : g === 12 || g === 14 ? x : z;
  return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
}
/** Gradient noise, roughly -1..1. */
export function noise(seed: number, x: number, y: number, z: number): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  x -= X; y -= Y; z -= Z;
  const u = fade(x), v = fade(y), w = fade(z);
  const x1 = x - 1, y1 = y - 1, z1 = z - 1;
  return lerp(
    lerp(lerp(grad(hash(seed, X, Y, Z), x, y, z), grad(hash(seed, X + 1, Y, Z), x1, y, z), u), lerp(grad(hash(seed, X, Y + 1, Z), x, y1, z), grad(hash(seed, X + 1, Y + 1, Z), x1, y1, z), u), v),
    lerp(lerp(grad(hash(seed, X, Y, Z + 1), x, y, z1), grad(hash(seed, X + 1, Y, Z + 1), x1, y, z1), u), lerp(grad(hash(seed, X, Y + 1, Z + 1), x, y1, z1), grad(hash(seed, X + 1, Y + 1, Z + 1), x1, y1, z1), u), v), w);
}
export function fbm(seed: number, x: number, y: number, z: number, oct = 5): number {
  let a = 0.5, s = 0, f = 1;
  for (let i = 0; i < oct; i++) { s += a * noise(seed + i * 131, x * f, y * f, z * f); a *= 0.5; f *= 2.03; }
  return s;
}
