/** Ages that are earned. Every people starts alike, and no one learns what belongs to a later age before their realm has entered it.
 *  What it takes is the same for a person and for an AI ruler. */
import { ERAS, TECHS } from './data.ts';
import { D } from './planet.ts';
import * as soc from './society.ts';
import { game } from './game.ts';
import type { Civ } from './state.ts';
import type { Sim } from './sim.ts';

export type GoalKey = 'learn' | 'people' | 'towns' | 'coin' | 'treaty' | 'school' | 'coal' | 'oil';
export interface Goal { key: GoalKey; have: number; want: number; /** or this many people, for a great city with no room to spread */ or?: number }
/** To enter each age: discoveries of the age before, people, towns, coin, and one thing of its own. */
const NEED: { learn: number; people: number; towns: number; coin: number; more?: [GoalKey, number] }[] = [
  { learn: 0, people: 0, towns: 0, coin: 0 }, { learn: 0, people: 0, towns: 0, coin: 0 },
  { learn: 6, people: 3e4, towns: 3, coin: 4e3 }, // Bronze
  { learn: 5, people: 1.5e5, towns: 4, coin: 2e4, more: ['treaty', 1] }, // Classical
  { learn: 4, people: 6e5, towns: 5, coin: 1e5, more: ['school', 0.07] }, // Medieval
  { learn: 6, people: 2.5e6, towns: 6, coin: 5e5, more: ['treaty', 2] }, // Early modern
  { learn: 5, people: 7e6, towns: 7, coin: 1.8e6, more: ['coal', 1] }, // Industrial
  { learn: 6, people: 1.2e7, towns: 8, coin: 4.5e6, more: ['oil', 1] }, // Modern
  { learn: 6, people: 2e7, towns: 8, coin: 1.2e7, more: ['school', 0.6] }, // Information
];
export const LAST = ERAS.length - 1;
/** Scholars work faster than in the plain course of history, so that an age is a sitting and not an evening. */
export const HASTE = [1, 1.1, 2.8, 6, 9, 4, 2.4, 1.8, 1.4];
/** What every people knows when the first towns open their gates. */
export const FIRST = ['farming', 'herding', 'pottery'];

/** What the chest of every realm holds at least when the thrones open, as a share of a year's output. */
export const DOWRY = 0.16;

/** What stands between this realm and its next age. Empty when there is none left. */
export function goals(S: Sim, c: Civ): Goal[] {
  const e = c.era + 1, n = NEED[e]; if (!n || e > LAST) return []; const st = S.st, bonds = S.rels(c.id).filter(r => r.met && !r.war && (r.trade || r.ally)).length, met = S.rels(c.id).filter(r => r.met && st.civs[r.a === c.id ? r.b : r.a].alive).length;
  const out: Goal[] = [{ key: 'learn', have: TECHS.filter(t => t.era === c.era && c.tech[t.id]).length, want: n.learn }, { key: 'people', have: Math.floor(c.pop), want: n.people }, { key: 'towns', have: c.towns, want: n.towns, or: n.people * 3 }];
  if (n.more) { const [k, w] = n.more; if (k === 'treaty') { if (met) out.push({ key: k, have: bonds, want: Math.min(w, met) }); } else out.push({ key: k, have: k === 'school' ? c.school : +soc.access(S, c, k === 'coal' ? D.COAL : D.OIL), want: w }); }
  out.push({ key: 'coin', have: Math.floor(Math.max(0, c.treasury)), want: price(c) }); return out;
}
/** Halls, feasts and new offices: the cost of an age. */
export const price = (c: Civ): number => NEED[c.era + 1]?.coin ?? 0;
/** For so many years after the thrones open, no one makes war on a people still in the stone age. */
export const TRUCE = 140;
export const sheltered = (S: Sim, c: Civ): boolean => !!S.cfg.ages && c.era < 2 && S.st.year < S.cfg.play!.start + TRUCE;
export const met = (g: Goal, pop = 0): boolean => g.have >= g.want || (g.or !== undefined && pop >= g.or);
export const ready = (S: Sim, c: Civ): boolean => { const g = goals(S, c); return g.length > 0 && g.every(q => met(q, c.pop)); };
/** Enter the next age, or say what is missing. */
export function advance(S: Sim, c: Civ): string | null {
  if (!S.cfg.ages) return 'Ages come by themselves in this world.'; const g = goals(S, c); if (!g.length) return 'There is no later age to enter.'; if (!g.every(q => met(q, c.pop))) return `${c.name} is not ready for the ${ERAS[c.era + 1]} age yet.`;
  const first = !S.st.civs.some(o => o.alive && o.era > c.era); c.treasury -= price(c); c.era++; c.focus = -1; c.legit = Math.min(1, c.legit + (first ? 0.12 : 0.07)); (game(S).seats[c.id].aged ??= [])[c.era] = S.st.year;
  S.log('culture', first ? 5 : 3, [c.id], c.capital, first ? `${c.name} is the first people in the world to enter the ${ERAS[c.era]} age.` : `${c.name} enters the ${ERAS[c.era]} age.`, [['Technologies', String(c.tech.reduce((a, b) => a + b, 0))], ['Income per head', c.wage.toFixed(1)]]); return null;
}
