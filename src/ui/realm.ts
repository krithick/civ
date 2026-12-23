/** Screens for a player who rules one civilization: the realm, its neighbours, its wars. */
import type { App, TL } from './main.ts';
import type { Civ } from '../engine/state.ts';
import type { Deal, Force } from '../engine/game.ts';
import type { GameView, View } from './worker.ts';
import { ERAS, GOVS } from '../engine/data.ts';
import { PARTS } from '../engine/game.ts';
import { STYLES } from '../engine/rulers.ts';
import type { Neighbour } from './country.ts';
import { popOf } from '../engine/economy.ts';
import { HUES } from './globe.ts';
import { bar, big, esc, icon, pct, swing, yr } from './dom.ts';

const act = (l: string, a: string, c = '', off = false) => `<button type="button" data-act="${esc(a)}" class="${c}" ${off ? 'disabled' : ''}>${l}</button>`;
const h = (t: string, x = '') => `<h3>${t}${x ? `<small>${x}</small>` : ''}</h3>`, dot = (c: Civ) => `<i class="dot" style="background:${HUES[c.hue]}"></i>`;
const PARTC = ['#3aa0d8', '#5f9a35', '#c98f0e', '#9a80e6', '#dd5f9b'], total = (q: number[]) => q[1] + q[2] + q[3] + q[4] + q[5];
/** Whose hand is on the tiller. */
export function holder(a: App, g: GameView, civ: number): string { const p = g.seats[civ]?.p; return !p ? 'AI ruler' : p === a.uid ? 'you' : esc(a.names[p.replace(/^~/, '')] || 'another player'); }
export const DEALS: [Deal, string][] = [['trade', 'Trade pact'], ['ally', 'Alliance'], ['peace', 'Peace'], ['tribute', 'Demand tribute']];
const place = (v: View, f: Force): string => { const o = v.owner[f.cell], t = o >= 0 ? v.towns.find(x => x.id === o) : null; return t ? (t.cell === f.cell ? `at ${esc(t.name)}` : `near ${esc(t.name)}`) : 'at sea or in the wilds'; };
export const doing = (v: View, f: Force): string => { const g = f.goal >= 0 ? v.towns.find(t => t.id === f.goal) : null; return f.ready > 0 ? `mustering ${place(v, f)}` : f.path.length ? `marching${g ? ` on ${esc(g.name)}` : ''}, ${place(v, f)}` : g ? `besieging ${esc(g.name)}, ${pct(f.siege)} done` : `waiting ${place(v, f)}`; };
export const sizeOf = (f: Force): string => [f.men >= 1 ? `${big(f.men)} soldiers` : '', f.ships > 0 ? `${Math.ceil(f.ships)} ship${f.ships > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');

/** Pick a throne. Shown until this player rules someone. */
export function thrones(a: App, t: TL): string {
  const v = t.view!, g = v.game!, list = v.civs.filter(c => c.alive).sort((x, y) => y.pop - x.pop), fell = g.seats.findIndex((s, i) => s.p === a.uid && !v.civs[i].alive);
  return `<div class="card city"><h4>${fell >= 0 ? `${esc(v.civs[fell].name)} has fallen` : 'Choose your throne'}</h4><p>${fell >= 0 ? 'Your realm is gone, but the world goes on. Take another people and begin again.' : 'Lead one people. Every other civilization is led by someone else, a person or an AI, under the same rules as you.'}</p></div>
  <ol class="rank">${list.slice(0, 40).map(c => { const who = g.seats[c.id]?.p; return `<li><button type="button" data-act="${who ? `civ:${c.id}` : `claim:${c.id}`}" ${who && who !== a.uid ? 'class="taken"' : ''}>${dot(c)}<b>${esc(c.name)}</b><span>${who ? `ruled by ${holder(a, g, c.id)}` : `${c.towns} town${c.towns > 1 ? 's' : ''}, ${ERAS[c.era].toLowerCase()}, led by a ${STYLES[g.styles[c.id]].toLowerCase()}`}</span><em>${big(c.pop)}</em></button></li>`; }).join('')}</ol>`;
}
/** Who is here, and what they say. Shared worlds only. */
export function company(a: App, t: TL): string {
  if (!a.net) return ''; const v = t.view!, P = a.net.people; return `${h('In this world now')}<ul class="plain">${P.map(p => { const c = v.civs[p.civ]; return `<li>${c ? dot(c) : ''}${p.me ? 'You' : esc(a.names[p.id] || 'A player')}${c ? `, ${esc(c.name)}` : ', watching'}${p.keeper ? ' <small>keeps time</small>' : ''}</li>`; }).join('') || '<li class="hint">Only you, for now.</li>'}</ul>
  ${a.chat.length ? `<ol class="talk">${a.chat.slice(-12).map(m => `<li><b>${esc(m.who)}</b> ${esc(m.text)}</li>`).join('')}</ol>` : ''}<form data-form="say"><input id="say" name="q" maxlength="200" autocomplete="off" placeholder="Say something to everyone here" aria-label="Message to the other players"><button>Send</button></form>`;
}

export function realm(a: App, t: TL): string {
  const v = t.view!, g = v.game!, c = v.civs[a.me]; if (!c?.alive) return thrones(a, t) + company(a, t);
  const rank = g.score.findIndex(q => q[0] === c.id) + 1, mail = g.offers.filter(o => o.to === c.id), sent = g.offers.filter(o => o.from === c.id), best = Math.max(1, ...g.score.map(total)), fear = g.me && g.me.fear >= 0 ? v.civs[g.me.fear] : null, wars = v.rels.filter(r => r.war && (r.a === c.id || r.b === c.id)), gdp = Math.max(1, c.gdp), seat = g.seats[c.id];
  return `<p class="lede">You lead <b>${esc(c.name)}</b>, ranked <b>${rank}</b> of ${g.score.length}. ${big(c.pop)} people in ${c.towns} settlement${c.towns > 1 ? 's' : ''}. ${esc(c.ruler.name)} sits on the throne in your name.</p>
  ${mail.length ? h('Letters for you') + mail.map(o => letter(v, o)).join('') : ''}${sent.length ? `<p class="hint">Waiting for an answer from ${[...new Set(sent.map(o => esc(v.civs[o.to].name)))].join(', ')}.</p>` : ''}
  ${wars.length ? `<p class="hot">At war with ${wars.map(r => esc(v.civs[r.a === c.id ? r.b : r.a].name)).join(', ')}. ${act('Go to war room', 'screen:war', 'link')}</p>` : fear ? `<p class="hint">Your generals fear ${esc(fear.name)} most. ${act('See your neighbours', 'screen:diplomacy', 'link')}</p>` : ''}
  <dl class="nums"><div><dt>Treasury</dt><dd>${big(c.treasury)}</dd></div><div><dt>War chest a year</dt><dd>${big(c.revenue * c.budget[0] * 0.6 - (g.me?.bill ?? 0))}</dd></div><div><dt>Legitimacy</dt><dd>${pct(c.legit)}</dd></div><div><dt>Happiness</dt><dd>${c.happy.toFixed(0)}</dd></div></dl>
  <p class="hint">The army’s share of the budget fills the war chest, which pays for soldiers, ships, colonies and gifts. ${c.treasury < gdp * 0.02 ? 'It is nearly empty: raise taxes or the army’s share under Economy.' : ''}</p>
  ${c.psi > 0.8 ? `<p class="hot">Unrest is close to breaking point (${c.psi.toFixed(2)} of 0.95). See Government.</p>` : ''}
  ${h('Standing of nations')}<ol class="stand">${g.score.slice(0, 14).map((q, i) => { const o = v.civs[q[0]]; return `<li><button type="button" data-act="civ:${o.id}" class="${o.id === a.me ? 'on' : ''}"><span>${i + 1}</span><b>${esc(o.name)}</b><em>${total(q).toFixed(0)}</em><i style="width:${(100 * total(q) / best).toFixed(1)}%">${[1, 2, 3, 4, 5].map(k => `<u style="flex:${q[k]};background:${PARTC[k - 1]}"></u>`).join('')}</i><small>${holder(a, g, o.id)}</small></button></li>`; }).join('')}</ol><ul class="key">${PARTS.map((p, i) => `<li><i style="background:${PARTC[i]}"></i>${p}</li>`).join('')}</ul>
  ${company(a, t)}
  ${h('While you are away')}<label class="mini wide">An AI regent<select id="regent" data-tool="regent">${['never steps in', 'steps in after 30 silent years', 'runs the realm for me'].map((x, i) => `<option value="${i}" ${seat?.regent === i ? 'selected' : ''}>${x}</option>`).join('')}</select></label><p class="hint">A regent defends you and answers letters. It never starts a war in your name.</p><div class="acts">${act('Step down from the throne', 'abdicate', 'link')}</div>`;
}
function letter(v: View, o: { id: number; from: number; kind: Deal; n: number; about: number; y: number }): string {
  const c = v.civs[o.from], x = v.civs[o.about], text = { trade: 'offers a trade pact.', ally: 'proposes an alliance.', peace: o.n > 0 ? `asks for peace and will pay ${pct(o.n)} of a year’s output.` : 'asks for peace.', tribute: `demands tribute: ${pct(o.n)} of a year’s output, or else.`, call: `calls on your alliance and asks you to join the war against ${esc(x?.name ?? '')}.` }[o.kind], no = o.kind === 'call' ? 'Refuse, and end the alliance' : 'Decline', yes = o.kind === 'call' ? 'Honour it' : o.kind === 'tribute' ? 'Pay' : 'Accept';
  return `<div class="card letter">${dot(c)}<b>${esc(c.name)}</b> ${text}<div class="acts">${act(yes, `answer:${o.id}:1`, 'main')}${act(no, `answer:${o.id}:0`)}<span class="hint">Lapses in ${Math.max(1, 6 - (v.year - o.y))} years</span></div></div>`;
}

/** One neighbour, what they think, and what can be asked of them. */
function court(a: App, t: TL, r: View['rels'][number], o: Civ): string {
  const v = t.view!, g = v.game!, m = a.pick.civ === o.id ? g.mind : null, ratio = g.might[o.id] / (g.might[a.me] || 1); return `<div class="card"><h4>${dot(o)}${esc(o.name)}</h4><p>${GOVS[o.gov].name} under ${esc(o.ruler.name)}, ${holder(a, g, o.id)}. ${g.seats[o.id]?.p ? '' : `At heart a ${STYLES[g.styles[o.id]].toLowerCase()}.`}</p>${swing('Opinion of you', r.view / 100, r.view.toFixed(0))}${bar('Their strength', ratio / 2.5, `${ratio.toFixed(1)} of yours`, ratio > 1.3 ? 'var(--hot)' : 'var(--gold)')}
    ${m ? DEALS.filter(([k]) => m[k].open).map(([k, n]) => `<div class="deal">${act(n, `offer:${o.id}:${k}`)}<span class="${m[k].ok ? 'cool' : 'hint'}">${g.seats[o.id]?.p ? 'It is their choice.' : `${m[k].ok ? 'Likely' : 'Unlikely'}. ${esc(m[k].why)}`}</span></div>`).join('') : ''}
    <div class="acts">${act('Send a gift', `present:${o.id}:0.25`)}${r.ally || r.trade ? act('End treaties', `break:${o.id}`) : ''}${r.war ? '' : act('Declare war', `declare:${o.id}`, 'danger')}${a.ai && !g.seats[o.id]?.p ? act(`Hear from ${esc(o.ruler.name.split(' ')[0])}`, 'ai:ruler') : ''}</div>${r.war ? `<p class="hot">At war since ${yr(r.war)}, over ${esc(r.cause)}.</p>` : r.ally ? `<p class="cool">Allies since ${yr(r.ally)}. If either is attacked, the other is called to fight.</p>` : ''}${r.ally ? '<p class="hint">Attacking an ally breaks your word, and every court will remember.</p>' : ''}</div>`;
}
export function diplomacy(a: App, t: TL): string {
  const v = t.view!, g = v.game!, me = v.civs[a.me]; if (!me?.alive) return thrones(a, t); const rels = v.rels.filter(r => r.a === a.me || r.b === a.me).map(r => ({ r, o: v.civs[r.a === a.me ? r.b : r.a] })).filter(q => q.o.alive).sort((x, y) => x.r.view - y.r.view), sel = rels.find(q => q.o.id === a.pick.civ);
  const head = sel ? court(a, t, sel.r, sel.o) : `<p class="lede">${rels.length ? 'Choose a neighbour to write to them.' : `${esc(me.name)} has not met anyone yet. Trade routes and ships find other peoples.`}</p>`;
  return `${g.offers.filter(o => o.to === a.me).map(o => letter(v, o)).join('')}${head}${h('Known peoples', 'coldest first')}${rels.map(({ r, o }) => `<button type="button" class="pickbar ${o.id === a.pick.civ ? 'on' : ''}" data-act="meet:${o.id}">${swing(`${dot(o)}${esc(o.name)}`, r.view / 100, r.war ? 'at war' : r.ally ? 'ally' : r.trade ? 'trade pact' : r.view.toFixed(0))}</button>`).join('')}`;
}

export function war(a: App, t: TL): string {
  const v = t.view!, g = v.game!, c = v.civs[a.me]; if (!c?.alive || !g.me) return thrones(a, t); const mine = g.forces.filter(f => f.civ === a.me), sel = mine.find(f => f.id === a.force), towns = v.towns.filter(x => x.civ === a.me), levyOf = (x: { id: number }) => g.me!.levy[x.id] ?? 0, pick = towns.find(x => x.id === a.pick.town) ?? [...towns].sort((x, y) => levyOf(y) - levyOf(x))[0], foes = v.rels.filter(r => r.war && (r.a === a.me || r.b === a.me)).map(r => v.civs[r.a === a.me ? r.b : r.a]), levy = g.me.levy[pick?.id] ?? 0, can = Math.min(levy, Math.floor((c.treasury / g.me.per1000) * 1000)), net = c.revenue * c.budget[0] * 0.6 - g.me.bill;
  return `<dl class="nums"><div><dt>War chest</dt><dd>${big(c.treasury)}</dd></div><div><dt>A year</dt><dd class="${net < 0 ? 'hot' : ''}">${net < 0 ? '−' : '+'}${big(Math.abs(net))}</dd></div></dl>${foes.length ? `<p class="hot">At war with ${foes.map(o => esc(o.name)).join(', ')}. War weariness ${pct(c.weary)}.</p>` : '<p class="hint">You are at peace. Wars are declared under Diplomacy.</p>'}
  ${h('Your forces', mine.length ? `upkeep ${big(g.me.bill)} a year` : '')}${mine.length ? mine.map(f => `<button type="button" class="unit ${f.id === a.force ? 'on' : ''}" data-act="force:${f.id}"><b>${esc(f.name)}</b><span>${sizeOf(f)}</span><small>${doing(v, f)}</small></button>`).join('') : '<p class="hint">No army stands ready. Raise one below.</p>'}
  ${sel ? `<div class="card"><h4>${esc(sel.name)}</h4>${bar('Spirit', sel.grit, pct(sel.grit), sel.grit < 0.5 ? 'var(--hot)' : 'var(--sea)')}<p class="hint on">Click the map to send it there: an enemy town to besiege it, your own to defend it${sel.ships > 0 ? ', or open sea to patrol. Ships off an enemy harbour cut its trade' : ''}.</p><div class="acts">${act('Halt', `halt:${sel.id}`)}${sel.men > 400 || sel.ships >= 2 ? act('Split in two', `split:${sel.id}`) : ''}${act('Disband', `disband:${sel.id}`)}</div></div>` : mine.length ? '<p class="hint">Choose a force here or on the globe, then click where it should go.</p>' : ''}
  ${pick ? `${h(`Raise at ${esc(pick.name)}`)}<p class="hint">Choose another of your towns on the globe to recruit there.</p><div class="slide"><label for="levy">Soldiers</label><input id="levy" type="range" min="100" max="${Math.max(100, can)}" step="${Math.max(10, Math.round(can / 60))}" value="${Math.max(100, Math.round(can * 0.6))}" data-keepval="1"><output>${big(Math.max(100, Math.round(can * 0.6)))}</output></div><div class="acts">${act('Raise soldiers', `raise:${pick.id}`, 'main', can < 100)}${pick.coastal && c.mul.sail >= 1 ? act(`Build a ship, ${big(g.me.ship)}`, `ships:${pick.id}:1`, '', c.treasury < g.me.ship) : ''}</div><p class="hint">${levy < 100 ? `${esc(pick.name)} gave soldiers lately. Wait a few years.` : `${big(g.me.per1000)} per thousand. They leave the fields, so the town works less.`} One ship carries ${big(g.me.cap)} soldiers.${pick.coastal ? '' : ' Ships are built in harbours on the sea.'}</p>` : ''}
  ${h('New shores')}<div class="acts">${act('Found a colony', 'tool:colony', a.tool?.kind === 'colony' ? 'on' : '')}</div><p class="hint">${a.tool?.kind === 'colony' ? 'Now click empty land. Ships let your people settle other islands.' : 'Send settlers to empty land within reach.'}</p>`;
}
/** Shown over the map when letters wait. */
export const postbag = (a: App, v: View): string => { const n = v.game && a.me >= 0 ? v.game.offers.filter(o => o.to === a.me).length : 0; return n ? `${icon('letter')}${n} letter${n > 1 ? 's' : ''} for you` : ''; };

/** The world as seen from inside a town: letters, news, neighbours, armies. */
export function around(a: App, t: TL, home: { id: number; civ: number }, near: Neighbour[], sel: number, news: { y: number; txt: string }[]): string {
  const v = t.view!, g = v.game, me = v.civs[home.civ], of = (id: number) => v.towns.find(x => x.id === id), bond = (c: number) => { if (c === me.id) return 'your people'; const r = v.rels.find(q => (q.a === c && q.b === me.id) || (q.b === c && q.a === me.id)); return !r ? 'not met yet' : r.war ? 'at war with you' : r.ally ? 'ally' : r.trade ? 'trade partner' : r.view < -25 ? 'hostile' : 'at peace'; };
  const mail = g ? g.offers.filter(o => o.to === a.me) : [], s = of(sel), c = s ? v.civs[s.civ] : null, n = near.find(o => o.id === sel), rel = c ? v.rels.find(q => (q.a === c.id && q.b === me.id) || (q.b === c.id && q.a === me.id)) : null, may = s && (g ? s.civ === a.me : true), route = s ? v.routes.find(r => (r.a === s.id && r.b === home.id) || (r.b === s.id && r.a === home.id)) : null, hosts = (g?.forces ?? []).map(f => ({ f, d: near.find(o => of(o.id)?.cell === f.cell) })).filter(q => q.f.civ === me.id || q.d);
  const card = s && c && n ? `<div class="card near"><h4>${dot(c)}${esc(s.name)}</h4><p>${s.civ === me.id ? `One of ${esc(me.name)}’s own towns` : `A town of ${esc(c.name)}, ${bond(c.id)}`}, ${n.way} of here. ${big(popOf(s))} people.${route ? ` A ${route.sea ? 'sea lane' : 'road'} joins it to this town.` : ''}</p><div class="acts">${may ? act(v.cities.includes(s.id) ? 'Go there' : 'Go there and govern it', `enter:${s.id}:1`, 'main') : ''}${act(`Back to ${esc(of(home.id)?.name ?? 'town')}`, 'nearby:-1')}</div></div>${g && c.id !== a.me && rel ? court(a, t, rel, c) : ''}` : '';
  return `${mail.length ? h('Letters for you') + mail.map(o => letter(v, o)).join('') : ''}${card}
  ${h('Neighbours', 'nearest first')}${near.length ? `<ol class="rank">${near.slice(0, 14).map(o => { const q = of(o.id); if (!q) return ''; const k = v.civs[q.civ]; return `<li><button type="button" data-act="nearby:${q.id}" class="${q.id === sel ? 'on' : ''}">${dot(k)}<b>${esc(q.name)}</b><span class="${bond(k.id) === 'at war with you' ? 'hot' : ''}">${k.id === me.id ? 'your people' : `${esc(k.name)}, ${bond(k.id)}`}, ${o.way}</span><em>${big(popOf(q))}</em></button></li>`; }).join('')}</ol>` : '<p class="hint">Nobody lives within sight of this town yet.</p>'}
  ${hosts.length ? `${h('Armies and fleets')}${hosts.slice(0, 8).map(({ f }) => `<button type="button" class="unit" data-act="host:${f.id}"><b>${f.civ === me.id ? '' : `${esc(v.civs[f.civ].name)}: `}${esc(f.name)}</b><span>${sizeOf(f)}</span><small>${doing(v, f)}</small></button>`).join('')}` : ''}
  ${news.length ? `${h('News')}<ol class="news">${news.map(e => `<li><time>${yr(e.y)}</time>${esc(e.txt)}</li>`).join('')}</ol>` : ''}${g ? company(a, t) : ''}`;
}
