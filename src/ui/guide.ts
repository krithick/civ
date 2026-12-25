/** A guided start: one small step at a time, in the player's own country and the same shared world.
 *  Nothing here changes a rule. Each step looks at how things stand, and steps that make no sense for this country wait or stand aside. */
import { ERAS, TECHS, TX } from '../engine/data.ts';
import { D } from '../engine/planet.ts';
import { RES } from '../engine/supply.ts';
import { BI, BT } from '../engine/citydata.ts';
import { lacking } from '../engine/city.ts';
import type { Civ, Settlement } from '../engine/state.ts';
import type { Force } from '../engine/game.ts';
import { esc } from './dom.ts';
import type { App } from './main.ts';
import type { View } from './worker.ts';

/** past: steps behind the player. did: orders given since the guide began. now: the step on the card. */
export interface Guide { on: boolean; past: string[]; did: string[]; now: string; /** homes standing when the step to build some began */ homes: number }
export const fresh = (): Guide => ({ on: true, past: [], did: [], now: '', homes: -1 });
/** Where the ring goes: the first of these that can be seen. A selector, a place on the globe, or free ground in the town. */
export type Aim = string | { cell: number } | { plot: [number, number] };
export interface Ctx { a: App; playing: boolean; /** free ground for a home in the town on screen */ plot?: [number, number] | null; /** the place the ring goes to is in plain sight */ seen?: boolean; /** a finger rather than a mouse */ touch?: boolean; /** seconds a year takes at the present speed */ secs?: number }
export interface Step {
  key: string; title(c: Ctx): string; say(c: Ctx): string; done(c: Ctx): boolean; aim?(c: Ctx): Aim[];
  /** false while it makes no sense for this country */ fits?(c: Ctx): boolean;
  /** a button that takes the player there: its words and what it does, in order */ go?(c: Ctx): [string, ...string[]] | null;
  /** read and acknowledged rather than done */ read?: boolean; /** may push another step aside */ urgent?: boolean;
}

// ------------------------------------------------------------------- how things stand
const view = (c: Ctx): View => c.a.a.view!, me = (c: Ctx): Civ => view(c).civs[c.a.me], did = (c: Ctx, ...k: string[]) => k.some(x => c.a.guide.did.includes(x)), name = (x: { name: string } | undefined) => `<b>${esc(x?.name ?? '')}</b>`;
const capital = (c: Ctx): Settlement => view(c).towns.find(t => t.id === me(c).capital)!, homes = (c: Ctx) => c.a.city?.v?.city.b.filter(b => b.t === HOUSE).length ?? 0, HOUSE = BI.house;
const on = (c: Ctx, s: string) => !c.a.city && c.a.screen === s, mine = (c: Ctx) => c.a.pick.civ === c.a.me;
const wars = (c: Ctx): Civ[] => view(c).rels.filter(r => r.war && (r.a === c.a.me || r.b === c.a.me)).map(r => view(c).civs[r.a === c.a.me ? r.b : r.a]).filter(o => o.alive);
const mail = (c: Ctx) => view(c).game!.offers.filter(o => o.to === c.a.me).length;
/** Raw materials this country needs and cannot get enough of. */
export function lacks(v: View, civ: number): number[] { const b = v.game?.seats[civ]?.books; return b ? RES.map((_, r) => r).filter(r => b[r][1] >= 1 && b[r][0] + b[r][2] < b[r][1] * 0.95) : []; }
/** Someone who would sign a trade pact, best first: those with what this country lacks, then the friendliest. */
export function friend(v: View, civ: number): Civ | null {
  const c = v.civs[civ], w = TX.writing, want = lacks(v, civ); if (!c?.alive || !c.tech[w]) return null; let best: Civ | null = null, bs = -Infinity;
  for (const r of v.rels) { if ((r.a !== civ && r.b !== civ) || r.war || r.trade || r.view < -15) continue; const o = v.civs[r.a === civ ? r.b : r.a]; if (!o?.alive || !o.tech[w] || o.laws[2] === 0 || v.game?.seats[o.id]?.p) continue; const b = v.game?.seats[o.id]?.books, s = (b ? want.filter(k => b[k][0] > b[k][1] * 1.1).length * 60 : 0) + r.view + Math.log10(1 + o.pop); if (s > bs) { bs = s; best = o; } }
  return best;
}
/** How much a realm has to fear from those around it: the worst of their strength against its own, weighed by how they feel. */
export function danger(v: View, civ: number): number { const m = v.game!.might; let w = 0; for (const r of v.rels) { if ((r.a !== civ && r.b !== civ) || r.ally) continue; const o = r.a === civ ? r.b : r.a; if (v.civs[o].alive) w = Math.max(w, (m[o] / Math.max(1, m[civ])) * (r.war ? 2 : Math.max(0.2, 0.6 - r.view / 60))); } return w; }
/** A good first throne: at peace, with towns to run, someone to befriend, or at least a neighbour already met, and little to fear. Large helps, but the very strongest are left out so there is something to climb. */
export function throne(v: View): Civ | null {
  const g = v.game; if (!g) return null; const free = v.civs.filter(c => c.alive && !g.seats[c.id]?.p), calm = free.filter(c => !v.rels.some(r => r.war && (r.a === c.id || r.b === c.id))), many = (l: Civ[]) => l.filter(c => c.towns >= 3), pals = calm.filter(c => friend(v, c.id)), known = calm.filter(c => v.rels.some(r => r.a === c.id || r.b === c.id));
  const from = [many(pals), pals, many(known), known, many(calm), calm].find(l => l.length) ?? free, list = [...from].sort((x, y) => g.might[y.id] - g.might[x.id]).slice(Math.floor(from.length * 0.1)), size = [...list].sort((x, y) => y.pop - x.pop), score = new Map(list.map(c => [c, danger(v, c.id) + (0.35 * size.indexOf(c)) / size.length]));
  return list.sort((x, y) => score.get(x)! - score.get(y)!)[0] ?? null;
}
/** What scholars could take up now, the cheapest first. */
export function study(v: View, c: Civ): number {
  const own = new Set<number>(); for (const t of v.towns) if (t.civ === c.id) for (const i of t.cells) if (v.dep[i] !== D.NONE) own.add(v.dep[i]);
  const l = TECHS.filter(q => !c.tech[q.id] && (!v.game?.me?.goals || q.era <= c.era) && q.id !== c.focus && q.pre.every(p => c.tech[p]) && q.need.every(d => own.has(d))).sort((x, y) => x.cost * (1 - (c.prog[x.id] ?? 0) / x.cost) - y.cost * (1 - (c.prog[y.id] ?? 0) / y.cost)); return l[0]?.id ?? -1;
}
/** An army at home and a place to send it over its own or unclaimed land: the next town if there is one that way, else open country.
 *  A click beside a town counts as the town itself, so open country must lie at least two steps from the town it belongs to. */
export function errand(v: View, civ: number, nbr: ArrayLike<number>, land: ArrayLike<number>, pick = -1): { f: Force; cell: number; town: Settlement | null } | null {
  const town = new Map(v.towns.map(t => [t.id, t])), own = (i: number) => town.get(v.owner[i])?.civ === civ, seat = new Map(v.towns.filter(t => t.civ === civ).map(t => [t.cell, t])), beside = (i: number) => { const c = town.get(v.owner[i])?.cell; if (c === undefined) return false; for (let q = 0; q < 6; q++) if (nbr[i * 6 + q] === c) return true; return false; };
  for (const f of v.game!.forces.filter(q => q.civ === civ && q.men >= 40 && own(q.cell)).sort((x, y) => +(y.id === pick) - +(x.id === pick) || y.men - x.men)) {
    const seen = new Set([f.cell]); let ring = [f.cell], last = -1; for (let k = 0; k < 40 && ring.length; k++) { const next: number[] = []; for (const i of ring) for (let q = 0; q < 6; q++) { const j = nbr[i * 6 + q]; if (j < 0 || seen.has(j) || !land[j] || (v.owner[j] >= 0 && !own(j))) continue; seen.add(j); next.push(j); const t = seat.get(j); if (t) return { f, cell: j, town: t }; if (k < 3 && !beside(j)) last = j; } ring = next; }
    if (last >= 0) return { f, cell: last, town: null };
  }
  return null;
}
/** Soldiers the richest recruiting ground can give and the war chest can pay for. */
const levy = (c: Ctx) => { const m = view(c).game!.me; return m ? Math.min(Math.max(0, ...Object.values(m.levy)), Math.floor((me(c).treasury / m.per1000) * 1000)) : 0; };
/** How far the present study has come, 0 to 1. */
const busy = (c: Ctx) => { const f = me(c).focus; return f >= 0 ? (me(c).prog[f] ?? 0) / TECHS[f].cost : 0; };
const tap = (c: Ctx, big = false) => (c.touch ? (big ? 'Tap' : 'tap') : big ? 'Click' : 'click');
const run = (c: Ctx) => errand(view(c), c.a.me, c.a.a.world.rel.p.nbr, c.a.a.world.rel.p.land, c.a.force);
const still = (c: Ctx) => (c.playing || c.a.net ? '' : ' Time is paused, so press play to see it happen.');

// ------------------------------------------------------------------- the steps
export const STEPS: Step[] = [
  { key: 'throne', title: () => 'Choose your people', say: () => 'Everyone here is led by someone: an AI, or another player. Pick a people from the list, or let the guide choose a good first one.', done: c => c.a.me >= 0,
    go: c => { const o = throne(view(c)); return o ? [`Lead ${esc(o.name)}`, `claim:${o.id}`] : null; }, aim: c => ['#find', `#body .rank [data-act="claim:${throne(view(c))?.id}"]`] },
  { key: 'attack', urgent: true, read: true, fits: c => !c.a.city && wars(c).length > 0 && c.a.guide.past.includes('town'), title: c => `At war with ${esc(wars(c)[0]?.name ?? '')}`, say: () => 'An army inside a town makes it far harder to take. Under War you can bring yours home, and under Diplomacy you can ask for peace. Rulers grow tired of wars that go nowhere.', done: () => false,
    go: c => (on(c, 'war') ? null : ['Open War', 'screen:war']), aim: () => ['#rail [data-act="screen:war"]'] },
  { key: 'play', fits: c => !c.a.net, title: () => 'Let time run', say: c => `Nothing moves until you press play. ${c.secs ? `A year takes about ${Math.round(c.secs)} seconds at this speed, and time stops by itself when something needs you. ` : ''}${c.touch ? 'Press it again' : 'Press the space bar'} to pause whenever you want to think.`, done: c => c.playing, aim: () => ['#play'] },
  { key: 'tax', title: () => 'Fill the war chest', say: c => `Taxes pay for soldiers, ships and gifts. Move the tax slider: ${Math.round(me(c).tax * 100)}% now. More tax brings more money, but your people grow unhappy.`, done: c => did(c, 'tax', 'budget'),
    go: c => (on(c, 'economy') && mine(c) ? null : ['Open Economy', 'screen:economy']), aim: () => ['#tax', '#rail [data-act="screen:economy"]'] },
  { key: 'town', fits: c => !!capital(c), title: () => 'Step into your capital', say: c => `You can govern any of your towns street by street. Start with ${name(capital(c))}.${c.a.net ? '' : ' The world outside waits while you look around.'}`, done: c => !!c.a.city?.v,
    go: c => [`Enter ${esc(capital(c).name)}`, `enter:${capital(c).id}:1`] },
  { key: 'homes', fits: c => !!capital(c) && (!c.a.city?.v || !lacking(c.a.city.v.city, BT[HOUSE])), title: () => 'Build some homes', say: c => (!c.a.city ? 'Homes bring people, and people work and pay taxes. Go back into your town to build one.' : c.a.city.armed === HOUSE ? `Now ${tap(c)} ${c.plot ? 'the ringed ground' : 'free ground'} beside the street. Drag to place a whole row.` : 'Homes bring people, and people work and pay taxes. Choose Homes.'), done: c => did(c, 'city:h') && !!c.a.city && homes(c) > c.a.guide.homes,
    go: c => (c.a.city ? null : ['Back to the town', `enter:${capital(c).id}:1`]), aim: c => (c.a.city?.armed === HOUSE ? (c.plot ? [{ plot: c.plot }] : []) : ['#t-house', '#rail [data-act="cat:homes"]']) },
  { key: 'back', fits: c => !!c.a.city, title: () => 'Rise above the town', say: c => `Your town is part of the world. ${c.touch ? 'Bring two fingers together' : 'Scroll out'} and keep going: the fields and neighbours come into view, and then the whole globe.`, done: c => !c.a.city, go: () => ['World map', 'leave'], aim: () => ['#back'] },
  { key: 'age', read: true, fits: c => !!view(c).game!.me?.goals?.length, title: c => `Your goal: the ${ERAS[me(c).era + 1]?.toLowerCase()} age`, say: () => 'Every people starts in the stone age. Learn, grow and settle to earn the next one: it opens new buildings, soldiers and laws. Your next goal always stands at the top of the map.', done: () => false,
    go: c => (on(c, 'ages') ? null : ['See the ages', 'screen:ages']), aim: c => (on(c, 'ages') ? [] : ['#quest', '#rail [data-act="screen:ages"]']) },
  { key: 'settle', fits: c => { const g = view(c).game!.me; return !!g?.goals?.some(q => q.key === 'towns' && q.have < q.want) && !!g.haven && g.haven.bill <= me(c).treasury; }, title: () => 'Found another town', say: c => `More towns mean more people and more land, and the next age asks for them. ${c.a.tool?.kind === 'colony' ? `${tap(c, true)} the ringed land, and settlers set out.` : 'Your settlers have found a good place.'}`, done: c => did(c, 'colony'),
    go: c => (c.a.tool?.kind === 'colony' ? null : ['Send settlers', 'found']), aim: c => (c.a.tool?.kind === 'colony' ? [{ cell: view(c).game!.me!.haven!.cell }] : []) },
  { key: 'learning', read: true, fits: c => busy(c) >= 0.08 && !c.a.guide.past.includes('study'), title: () => 'Your scholars are at work', say: c => `They have done ${Math.round(busy(c) * 100)}% of <b>${TECHS[me(c).focus].name}</b>, so leave them to it. When it is done, choose the next discovery under Technology.`, done: () => false, go: c => (on(c, 'technology') && mine(c) ? null : ['Open Technology', 'screen:technology']) },
  { key: 'study', fits: c => busy(c) < 0.08 && !c.a.guide.past.includes('learning') && study(view(c), me(c)) >= 0, title: () => 'Choose what to study', say: c => { const t = TECHS[study(view(c), me(c))]; return `Scholars find things sooner when you point the way. <b>${t?.name ?? ''}</b> is within reach. Choose it, then set them to work.`; }, done: c => did(c, 'research'),
    go: c => (on(c, 'technology') && mine(c) ? null : ['Open Technology', 'screen:technology']), aim: c => ['#body [data-act^="research:"]', `#body [data-act="tech:${study(view(c), me(c))}"]`, '#rail [data-act="screen:technology"]'] },
  { key: 'mail', fits: c => mail(c) > 0, title: c => (mail(c) > 1 ? 'Letters for you' : 'A letter for you'), say: () => 'Other rulers write when they want something. Accept or decline. A letter you ignore lapses after a few years.', done: c => did(c, 'answer', 'answers'),
    go: c => (on(c, 'realm') || on(c, 'diplomacy') ? null : ['Read them', 'screen:realm']), aim: () => ['#body .letter .acts', '#mail'] },
  { key: 'friend', fits: c => !!friend(view(c), c.a.me), title: () => 'Make a friend', say: c => { const o = friend(view(c), c.a.me), want = o ? lacks(view(c), c.a.me).filter(r => { const b = view(c).game!.seats[o.id]?.books; return b && b[r][0] > b[r][1]; }).map(r => RES[r].name.toLowerCase()) : []; return `${name(o ?? undefined)} should agree to a trade pact. Partners grow richer together${want.length ? `, and they have the ${want.join(' and ')} you lack` : c.a.a.cfg.supply ? ', and sell each other raw materials' : ''}.${did(c, 'offer') ? '' : still(c)}`; }, done: c => did(c, 'offer', 'answer', 'answers'),
    go: c => { const o = friend(view(c), c.a.me); return !o || (on(c, 'diplomacy') && c.a.pick.civ === o.id) ? null : [`Write to ${esc(o.name)}`, 'screen:diplomacy', `meet:${o.id}`]; }, aim: c => { const o = friend(view(c), c.a.me); return [`#body [data-act="offer:${o?.id}:trade"]`, '#rail [data-act="screen:diplomacy"]']; } },
  { key: 'stores', read: true, fits: c => !!c.a.a.cfg.supply && !!view(c).game!.seats[c.a.me]?.books?.some(b => b[1] >= 1), title: () => 'Mind your supplies', say: c => { const l = lacks(view(c), c.a.me).map(r => RES[r].name.toLowerCase()); return l.length ? `Your country runs short of <b>${l.join(' and ')}</b>. Resources shows who has some to spare. Buy it through a trade pact, or take the land it lies under.` : 'Armies and workshops use up horses, iron, coal and oil. You have enough today. A war or a broken pact can change that in a year.'; }, done: () => false,
    go: c => (on(c, 'resources') ? null : ['Open Resources', 'screen:resources']), aim: c => (on(c, 'resources') ? [] : ['#rail [data-act="screen:resources"]']) },
  { key: 'raise', fits: c => levy(c) >= 100, title: () => 'Raise more soldiers', say: () => 'Choose how many, then raise them. They leave their fields and cost money every year, so call up only what you need.', done: c => did(c, 'raise'),
    go: c => (on(c, 'war') ? null : ['Open War', 'screen:war']), aim: () => ['#body [data-act^="raise:"]', '#rail [data-act="screen:war"]'] },
  { key: 'march', fits: c => !!run(c), title: () => 'Command your army', say: c => { const e = run(c)!; return c.a.force === e.f.id ? `Now ${tap(c)} ${e.town ? `${name(e.town)} on the map` : 'the ringed place on the map'}, and the ${esc(e.f.name)} will march there.${still(c)}` : `Choose the ${name(e.f)} from your forces, then a place to send it. Armies guard your towns, or take those of an enemy.`; }, done: c => did(c, 'march'),
    go: c => { const e = run(c)!; return c.a.force === e.f.id ? (c.seen ? null : ['Show me where', `look:${e.cell}`]) : on(c, 'war') ? null : ['Open War', 'screen:war']; }, aim: c => { const e = run(c)!; return c.a.force === e.f.id ? [{ cell: e.cell }] : [`#body [data-act="force:${e.f.id}"]`, '#rail [data-act="screen:war"]']; } },
  { key: 'end', read: true, title: () => 'The world is yours', say: c => (view(c).game!.me?.goals?.length ? `You know how to rule: money, towns, friends and armies. The ${ERAS[me(c).era + 1].toLowerCase()} age comes next${view(c).civs.some(o => o.alive && o.era > me(c).era) ? `, and others have entered it before you. Lead ${name(me(c))} after them.` : `, and others are after it too. Will ${name(me(c))} be first?`}` : `You know how to rule: money, towns, friends and armies. Next you could settle empty land under War, take a rival’s town, or climb the standing of nations. Where will you lead ${name(me(c))}?`), done: () => false },
];
const BY = new Map(STEPS.map(s => [s.key, s]));
const fits = (s: Step, c: Ctx) => s.key === 'throne' || (c.a.me >= 0 && !!me(c)?.alive && (s.fits?.(c) ?? true));

/** The step to show. The one on the card stays there until it is done or no longer fits, so nothing jumps while the player acts. */
export function current(c: Ctx): Step {
  const g = c.a.guide; if (c.a.me < 0) return BY.get('throne')!; const open = STEPS.filter(s => s.key !== 'throne' && s.key !== 'end' && !g.past.includes(s.key) && fits(s, c)), hot = open.find(s => s.urgent), now = open.find(s => s.key === g.now); if (hot) return hot; if (now) return now;
  for (const s of open) { if (s.done(c)) { g.past.push(s.key); continue; } return s; } return BY.get('end')!;
}
/** How far along, 0 to 1. Steps that do not fit this country are not counted. */
export function progress(c: Ctx): number { const core = STEPS.filter(s => !s.urgent && s.key !== 'mail' && s.key !== 'end'), past = core.filter(s => c.a.guide.past.includes(s.key) || (s.key === 'throne' && c.a.me >= 0)), left = core.filter(s => !past.includes(s) && (c.a.me < 0 || fits(s, c) || s.key === 'back')); return past.length / Math.max(1, past.length + left.length); }

export function card(c: Ctx, s: Step, cheer: boolean): string {
  const go = cheer ? null : s.go?.(c) ?? null, last = s.key === 'end', b = (l: string, a: string, k = '') => `<button type="button" id="g-${k || 'x'}-${a}" data-guide="${a}" class="${k}">${l}</button>`; // an id each, so that one button never turns into another under the pointer
  return `<div class="way" role="progressbar" aria-label="Guide" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(100 * (last ? 1 : progress(c)))}"><i style="width:${(100 * (last ? 1 : progress(c))).toFixed(0)}%"></i></div>${b('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>', 'hide', 'x').replace('<button', '<button aria-label="Hide the guide"')}<h4>${cheer ? 'Well done' : s.title(c)}</h4>${cheer ? '' : `<p>${s.say(c)}</p>`}${cheer ? '' : `<div class="acts">${go ? b(go[0], 'go', 'main') : s.read ? b(last ? 'Start ruling' : 'Got it', last ? 'end' : 'skip', 'main') : ''}${last || (s.read && !go) || s.key === 'throne' ? '' : b('Skip', 'skip', 'link')}</div>`}`;
}
