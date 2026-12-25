/** The ages page, the goal that always stands on the map, and the moments worth stopping the clock for. */
import { ERAS, GOVS, L, TECHS, TX } from '../engine/data.ts';
import { BT } from '../engine/citydata.ts';
import { UNITS } from '../engine/units.ts';
import { TRUCE, met } from '../engine/ages.ts';
import type { Goal } from '../engine/ages.ts';
import { big, esc, pct } from './dom.ts';
import { HUES } from './globe.ts';
import type { App, TL } from './main.ts';
import type { View } from './worker.ts';

const dot = (c: { hue: number }) => `<i class="dot" style="background:${HUES[c.hue]}"></i>`, low = (e: number) => ERAS[e].toLowerCase(), act = (l: string, a: string, c = '', off = false) => `<button type="button" data-act="${a}" class="${c}" ${off ? 'disabled' : ''}>${l}</button>`, era = (k: string) => (k ? TECHS[TX[k]].era : 1), list = (l: string[]) => l.map(x => esc(x)).join(', ');
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>'.replace('12.500l4.500 4.500', '12.5l4.5 4.5').replace('7.500', '7.5'), RING = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="7"/></svg>';
/** What an age opens: its discoveries, and the buildings, soldiers and forms of rule they lead to. */
export function opens(e: number) { return { learn: TECHS.filter(t => t.era === e).map(t => t.name), build: BT.filter(b => b.tech && era(b.tech) === e).map(b => b.name), units: UNITS.filter(u => u.tech && era(u.tech) === e).map(u => u.name), rule: GOVS.filter(g => g.need && era(g.need) === e).map(g => g.name) }; }
const num = (x: number) => big(x).replace(/\.0(?=\D|$)/, '');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** One goal in a few words: what is wanted, how far it is, and where to work on it. */
/** Why few can read: no school at all, only scribes where all could learn, or too little money. */
const lesson = (c: { laws: number[]; tech: number[] }, want: number): 'law' | 'public' | 'money' => (c.laws[L.SCHOOL] === 0 ? 'law' : c.laws[L.SCHOOL] === 1 && want > 0.15 && c.tech[TX.printing] ? 'public' : 'money');
function row(g: Goal, c: { era: number; pop: number; treasury: number; laws: number[]; tech: number[] }, haven: { bill: number } | null): string {
  const ok = met(g, c.pop), [title, note, to, go] = ({
    learn: [`${g.want} discoveries of the ${low(c.era)} age`, `You have ${g.have}. Scholars work faster on what you choose.`, 'screen:technology', 'Choose'],
    people: [`${num(g.want)} people`, `You have ${num(g.have)}. Better farming and new land feed more.`, '', ''],
    towns: [plural(g.want, 'town'), `You have ${g.have}.${g.or ? ` One great people of ${num(g.or)} will do as well.` : ''}${haven ? ` Settlers cost ${num(haven.bill)}${haven.bill > c.treasury ? `, and you have ${num(c.treasury)}` : ''}.` : ''}`, haven && haven.bill <= c.treasury ? 'found' : '', 'Send settlers'],
    treaty: [g.want > 1 ? `Treaties with ${g.want} peoples` : 'A treaty with another people', `You have ${g.have}. A trade pact or an alliance counts. Both sides need writing.`, 'screen:diplomacy', 'Write'],
    school: [`${pct(g.want)} can read and write`, `Now ${pct(g.have)}. ${{ law: `Your people have no schools. Choose scribal schools under Government${c.tech[TX.writing] ? '' : ', once you know writing'}.`, public: 'Scribes are few. Choose public schools under Government.', money: 'Give schools more of the budget.' }[lesson(c, g.want)]}`, lesson(c, g.want) === 'money' ? 'screen:economy' : 'screen:government', lesson(c, g.want) === 'money' ? 'Budget' : 'Laws'],
    coal: ['Coal', g.have ? 'You have a supply.' : 'Own a coal field, or trade with a people who does.', 'screen:resources', 'Look'], oil: ['Oil', g.have ? 'You have a supply.' : 'Own an oil field, or trade with a people who does.', 'screen:resources', 'Look'],
    coin: [`${num(g.want)} in the war chest`, `You have ${num(g.have)}. Taxes and the army’s share of the budget fill it.`, 'screen:economy', 'Taxes'],
  } as Record<Goal['key'], string[]>)[g.key]; const part = ok ? 1 : Math.min(1, g.have / g.want);
  return `<div class="goalrow ${ok ? 'yes' : ''}">${ok ? TICK : RING}<b>${title}</b>${ok || !to ? '<i></i>' : act(go, to)}<div class="track" role="img" aria-label="${pct(part)} done"><i style="width:${(part * 100).toFixed(0)}%"></i></div>${ok ? '' : `<span>${note}</span>`}</div>`;
}
export function ages(a: App, t: TL): string {
  const v = t.view!, g = v.game!, c = v.civs[a.me]; if (!c?.alive || !g.me) return '<p class="lede">Take a throne first. Ages are earned by those who rule.</p>'; const G = g.me.goals ?? [], live = v.civs.filter(o => o.alive), ahead = live.filter(o => o.era > c.era).length, next = c.era + 1, done = G.length > 0 && G.every(q => met(q, c.pop)), N = ERAS[next] ? opens(next) : null, now = opens(c.era), left = now.learn.length - TECHS.filter(q => q.era === c.era && c.tech[q.id]).length;
  const brings = (o: ReturnType<typeof opens>) => [['To discover', o.learn], ['To build', o.build], ['To command', o.units], ['Ways to rule', o.rule]].filter(q => q[1].length).map(q => `<p class="brings"><b>${q[0]}:</b> ${list(q[1] as string[])}.</p>`).join('');
  return `<p class="lede">You are in the <b>${low(c.era)} age</b>. ${ahead ? `${plural(ahead, 'people is', 'peoples are')} ahead of you.` : live.some(o => o.id !== c.id && o.era === c.era) ? 'No one is ahead of you.' : 'You lead the world.'}</p>${c.era < 2 && t.cfg.play && v.year < t.cfg.play.start + TRUCE ? `<p class="hint">Until the year ${t.cfg.play.start + TRUCE} no one makes war on stone age peoples. After that, or once you leave the stone age, you need soldiers.</p>` : ''}
  ${N ? `<div class="card aim"><h4>To enter the ${low(next)} age</h4>${G.map(q => row(q, c, g.me!.haven)).join('')}${act(done ? `Enter the ${low(next)} age` : `${plural(G.filter(q => !met(q, c.pop)).length, 'goal')} to go`, 'advance', 'main big', !done)}</div><h3>What the ${low(next)} age opens</h3>${brings(N)}` : '<p>This is the last age there is. Now it is about who leads it.</p>'}
  <h3>Open to you now<small>${left ? `${left} still to discover` : 'all discovered'}</small></h3>${brings(now)}
  <h3>The race</h3><ol class="ladder">${ERAS.map((_, e) => e).filter(e => e >= 1).reverse().map(e => { const at = live.filter(o => o.era === e).sort((x, y) => +(y.id === a.me) - +(x.id === a.me) || y.pop - x.pop), year = g.seats[a.me]?.aged?.[e]; return at.length || e <= next ? `<li class="${e === c.era ? 'here' : e < c.era ? 'past' : ''}"><b>${ERAS[e]}</b><span>${at.slice(0, 8).map(o => (o.id === a.me ? '<span class="you">You</span>' : `${dot(o)}${esc(o.name)}`)).join(', ')}${at.length > 8 ? ` and ${at.length - 8} more` : ''}${!at.length ? '<span class="hint">no one yet</span>' : ''}${year && e < c.era ? ` <span class="hint">you, year ${year}</span>` : ''}</span></li>` : ''; }).join('')}</ol>`;
}
const FIRST = ['towns', 'learn', 'treaty', 'school', 'coal', 'oil', 'people', 'coin'];
/** The goal on the map: what comes next, in one line. */
export function quest(a: App, v: View): { html: string; go: boolean } | null {
  const c = v.civs[a.me], G = v.game?.me?.goals; if (!c?.alive || !G?.length) return null; const open = G.filter(q => !met(q, c.pop)).sort((x, y) => FIRST.indexOf(x.key) - FIRST.indexOf(y.key)), g = open[0], next = low(c.era + 1);
  const say = !g ? `Enter the ${next} age` : { learn: `Make ${plural(g.want - g.have, 'more discovery', 'more discoveries')}`, people: `Grow to ${num(g.want)} people, now ${num(g.have)}`, towns: `Found ${plural(g.want - g.have, 'more town')}`, treaty: `Sign ${plural(g.want - g.have, 'more treaty', 'more treaties')}`, school: { law: 'Open schools for your people', public: 'Open schools for everyone', money: `Teach ${pct(g.want)} to read, now ${pct(g.have)}` }[lesson(c, g.want)], coal: 'Find a supply of coal', oil: 'Find a supply of oil', coin: `Save ${num(g.want)}, now ${num(g.have)}` }[g.key];
  return { go: !g, html: `<small>${g ? `Next: the ${next} age` : 'Your people are ready'}</small><b>${say}</b><span class="pips">${G.map(q => `<i class="${met(q, c.pop) ? 'yes' : ''}"></i>`).join('')}</span>` };
}
export interface Alarm { say: string; /** a button: its word and what it does */ go?: [string, string] }
/** Things a ruler would want to be woken for, each with a name that lasts as long as it does. */
export function alarms(v: View, me: number, start = Infinity): Map<string, Alarm> {
  const o = new Map<string, Alarm>(), c = v.civs[me], g = v.game; if (!c?.alive || !g) return o; const foes = new Set<number>(), town = new Map(v.towns.map(t => [t.id, t]));
  for (const r of v.rels) if (r.war && (r.a === me || r.b === me)) { const f = r.a === me ? r.b : r.a; foes.add(f); o.set(`war:${f}:${r.war}`, { say: `You are at war with ${v.civs[f].name}.`, go: ['War room', 'screen:war'] }); }
  for (const f of g.forces) { const t = town.get(f.goal); if (t && t.civ === me && foes.has(f.civ) && f.cell === t.cell && !f.path.length) o.set(`siege:${t.id}:${f.civ}`, { say: `${v.civs[f.civ].name} lays siege to ${t.name}.`, go: ['Show me', `look:${t.cell}`] }); }
  if (c.era < 2 && v.year >= start + TRUCE - 25 && v.year < start + TRUCE) o.set('truce', { say: `The early peace ends in the year ${start + TRUCE}. Have soldiers ready by then.`, go: ['War room', 'screen:war'] });
  for (const q of g.offers) if (q.to === me && q.kind !== 'trade') o.set(`letter:${q.id}`, { say: `A letter from ${v.civs[q.from].name} needs your answer.`, go: ['Read it', 'screen:realm'] });
  if (g.me?.goals?.length && g.me.goals.every(q => met(q, c.pop))) o.set(`age:${c.era}`, { say: `Your people are ready for the ${low(c.era + 1)} age.`, go: ['See it', 'screen:ages'] }); return o;
}
