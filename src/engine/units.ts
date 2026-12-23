/** Kinds of army: what each is worth, what it beats, and how it is made, joined to a force and lost. */
import { TX } from './data.ts';
import { clamp } from './dmath.ts';
import type { Force } from './game.ts';
import type { Civ } from './state.ts';

export interface Unit {
  key: string; name: string; /** after a number: 500 guns */ many: string;
  /** technology that brings it, and the one that ends it */ tech: string; until?: string;
  /** worth of one, in foot soldiers, on land and in a siege, and at sea */ worth: number; siege: number; sea: number;
  /** foot soldiers' room it takes aboard a ship */ load: number;
  /** what one costs to make, in foot soldiers, when that is not its worth */ price?: number;
  /** share of what a realm makes when nothing presses */ base: number; note: string;
}
export const UNITS: Unit[] = [
  { key: 'archers', name: 'Archers', many: 'archers', tech: '', until: 'gunpowder', worth: 1, siege: 0.8, sea: 0, load: 1, base: 0.36, note: 'Beat foot soldiers. Ridden down by cavalry.' },
  { key: 'cavalry', name: 'Cavalry', many: 'cavalry', tech: 'riding', until: 'engine', worth: 3, siege: 0.4, sea: 0, load: 3, base: 0.36, note: 'Beat archers and guns. Stopped by foot soldiers.' },
  { key: 'engines', name: 'Siege engines', many: 'siege engines', tech: 'engineering', until: 'gunpowder', worth: 30, siege: 3.4, sea: 0, load: 8, base: 0.28, note: 'Bring down walls. Helpless in the open.' },
  { key: 'guns', name: 'Artillery', many: 'guns', tech: 'gunpowder', worth: 60, siege: 2.4, sea: 0, load: 12, base: 0.3, note: 'Beats foot soldiers and walls. Overrun by tanks and hit from the air.' },
  { key: 'tanks', name: 'Tanks', many: 'tanks', tech: 'engine', worth: 160, siege: 1.3, sea: 0, load: 30, base: 0.32, note: 'Beat foot soldiers and guns. Hunted by planes.' },
  { key: 'planes', name: 'Planes', many: 'planes', tech: 'aviation', worth: 300, siege: 1.5, sea: 420, load: 0, base: 0.26, note: 'Beat tanks and ships, and strike far off. Shot down by air defence.' },
  { key: 'flak', name: 'Air defence', many: 'air defence batteries', tech: 'aviation', worth: 120, siege: 0.2, sea: 0, load: 10, base: 0.16, note: 'Shoots down planes and missiles. Weak against anything on the ground.' },
  { key: 'missiles', name: 'Missiles', many: 'missiles', tech: 'electronics', worth: 0, siege: 0, sea: 0, load: 0, price: 700, base: 0.08, note: 'Launched once from your towns at a target far away. Air defence stops some.' },
  { key: 'warships', name: 'Warships', many: 'warships', tech: 'steam', worth: 0, siege: 0.4, sea: 2600, load: 0, price: 2200, base: 0.16, note: 'Guard your fleets and break the enemy’s. Planes are their bane.' },
];
export const KINDS = UNITS.length, U = Object.fromEntries(UNITS.map((x, k) => [x.key, k])) as Record<string, number>;
/** How well the row fights the column. The first row and column are foot soldiers, then the kinds in order. */
const VERSUS = [
  [1, 0.85, 1.25, 1.5, 0.8, 0.45, 0.25, 1.5, 1, 1], [1.45, 1, 0.45, 1.4, 0.8, 0.2, 0.15, 1, 1, 1], [0.9, 2.3, 1, 2, 1.9, 0.25, 0.1, 1.3, 1, 1], [0.5, 0.5, 0.3, 1, 0.6, 0.3, 0.05, 0.6, 1, 1], [1.5, 1.5, 1.1, 1.5, 1, 0.7, 0.1, 1.3, 1, 1],
  [1.7, 1.8, 1.8, 2, 1.4, 1, 0.2, 1.7, 1, 1], [1.2, 1.2, 1.3, 1.6, 1.6, 1.9, 1, 0.3, 1, 1.8], [0.35, 0.4, 0.4, 0.6, 0.5, 0.5, 3.2, 1, 1, 0.5], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];
export const beats = (a: number, b: number) => VERSUS[a + 1][b + 1];
export const none = (): number[] => new Array(KINDS).fill(0);
/** Can this realm still build that kind? */
export const builds = (c: Civ, k: number): boolean => { const q = UNITS[k]; return (!q.tech || !!c.tech[TX[q.tech]]) && !(q.until && c.tech[TX[q.until]]); };
const price = (k: number) => UNITS[k].price ?? UNITS[k].worth;
export const made = (k: number, worth: number) => worth / price(k);

/** Worth of a force's machines and riders, in foot soldiers. */
export function worth(u: number[] | undefined): number { let w = 0; if (u) for (let k = 0; k < KINDS; k++) w += u[k] * UNITS[k].worth; return w; }
export function seaWorth(u: number[] | undefined): number { let w = 0; if (u) for (let k = 0; k < KINDS; k++) w += u[k] * UNITS[k].sea; return w; }
export function room(f: Force): number { let w = f.men; if (f.u) for (let k = 0; k < KINDS; k++) w += f.u[k] * UNITS[k].load; return w; }
/** Fighting strength on land against one particular enemy: it depends on what stands on the other side. */
export function against(f: Force, foot: number, e: Force, run = 1): number {
  if (!f.u && !e.u) return foot; const all = e.men + worth(e.u), part = [all > 0 ? e.men / all : 1, ...UNITS.map((q, k) => (all > 0 && e.u ? (e.u[k] * q.worth) / all : 0))], how = (row: number) => { let m = 0; for (let j = 0; j <= KINDS; j++) m += part[j] * VERSUS[row][j]; return m; };
  let s = foot * how(0); if (f.u) for (let k = 0; k < KINDS; k++) if (f.u[k] > 0) s += f.u[k] * UNITS[k].worth * how(k + 1) * (run < 1 && (k === U.tanks || k === U.planes) ? run : 1); return s;
}
export function siegeWorth(u: number[] | undefined, run = 1): number { let w = 0; if (u) for (let k = 0; k < KINDS; k++) w += u[k] * (UNITS[k].worth || 200) * UNITS[k].siege * (run < 1 && (k === U.tanks || k === U.planes || k === U.warships) ? run : 1); return w; }
/** An army can keep machines and riders worth this much for each of its soldiers. Beyond that nobody is left to guard and supply them. */
export const SUPPORT = 1.2;
/** Worth of what this force could still take along. */
export const spare = (f: Force): number => Math.max(0, f.men * SUPPORT - worth(f.u));
/** Wear of one year. What has been overtaken by a better kind goes much faster. */
export function wear(c: Civ, u: number[] | undefined) { if (u) for (let k = 0; k < KINDS; k++) { u[k] *= builds(c, k) || !UNITS[k].until ? 0.94 : 0.8; if (u[k] < 0.5) u[k] = 0; } }
/** Lose a share of everything. */
export function thin(u: number[] | undefined, l: number) { if (u) for (let k = 0; k < KINDS; k++) { u[k] *= 1 - l; if (u[k] < 0.5) u[k] = 0; } }
export function join(a: Force, b: Force) { if (b.u) { a.u ??= none(); for (let k = 0; k < KINDS; k++) a.u[k] += b.u[k]; b.u = none(); } }
/** Move up to n of one kind between two lists. */
export function move(from: number[], to: number[], k: number, n: number): number { const x = clamp(n, 0, from[k]); from[k] -= x; to[k] += x; return x; }

/** What a realm's ordinary workshops turn out, given whom it is fighting. Shares add up to one. */
export function mix(c: Civ, coast: boolean, foe: number[], can?: number[]): number[] {
  const seen = worth(foe) || 1, air = (foe[U.planes] * UNITS[U.planes].worth) / seen, steel = (foe[U.tanks] * UNITS[U.tanks].worth) / seen, bow = (foe[U.archers] + foe[U.guns] * UNITS[U.guns].worth) / seen, s = UNITS.map((q, k) => (!builds(c, k) || (k === U.warships && !coast) ? 0 : q.base * (k === U.flak ? 1 + 3 * air : k === U.planes ? 1 + 1.5 * steel : k === U.cavalry ? 1 + bow : 1) * (can ? can[k] : 1))), all = s.reduce((a, b) => a + b, 0) || 1; return s.map(x => x / all);
}
/** A list in words, largest worth first: 800 tanks, 490 planes. */
export const roll = (u: number[] | undefined, big: (n: number) => string): string[] => (u ?? []).map((n, k) => ({ n: Math.round(n), k })).filter(x => x.n > 0).sort((a, b) => b.n * (UNITS[b.k].worth || 900) - a.n * (UNITS[a.k].worth || 900)).map(x => `${big(x.n)} ${UNITS[x.k].many}`);
