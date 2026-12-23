/** App shell: time control, selection, interventions, forks, saves, the historian. */
import { Host } from './host.ts';
import { GlobeWorld, HUES, Relief, Stage } from './globe.ts';
import type { Layer } from './globe.ts';
import { RENDER, SCREENS, cap, upto } from './panels.ts';
import type { Screen } from './panels.ts';
import { drawHistomap } from './histomap.ts';
import { $, big, chartHover, esc, icon, patch, yr } from './dom.ts';
import { CIV_METRICS, decode, encode } from '../engine/timeline.ts';
import type { Outcome, Seed, Series } from '../engine/timeline.ts';
import type { View } from './worker.ts';
import { CityScene, asSim } from './cityscene.ts';
import type { Overlay, Tool } from './cityscene.ts';
import { RAIL, SEASONS, cityPanel, goal, stats, tray } from './cityui.ts';
import type { CityState } from './cityui.ts';
import { BI, BT, STATUS, TICKS } from '../engine/citydata.ts';
import { DEFAULT_CONFIG } from '../engine/state.ts';
import type { Command, HistoryEvent, WorldConfig } from '../engine/state.ts';
import { seedFrom } from '../engine/dmath.ts';
import { DEPOSITS } from '../engine/planet.ts';
import { ERAS, GOVS, LAWS, TECHS, TRAITS } from '../engine/data.ts';

export interface TL { host: Host; world: GlobeWorld; view: View | null; events: HistoryEvent[]; series: Series; cfg: WorldConfig; cmds: Command[]; head: number; sub: number }
export interface App {
  a: TL; b: TL | null; fork: { year: number; label: string; seed: Seed; na: number } | null; year: number; screen: Screen; layer: Layer; pick: { civ: number; town: number }; tech: number; metric: string;
  hist: { kind: string; w: number; mine: boolean }; open: string; tool: { kind: 'settle' } | { kind: 'colony' } | { kind: 'deposit'; dep: number } | null; ai: boolean; canSave: boolean; voice: { kind: string; title: string; text: string; busy: boolean; civ: number } | null; luck: { rows: { a: Outcome; b: Outcome }[]; total: number; years: number } | null; city: CityState | null;
}
declare global { interface Window { claude?: { use(n: string): Promise<unknown>; hot?: { data?: unknown; snapshot(f: () => unknown): void; ready?(f: (d: unknown) => void): void } } } }
type Sample = (input: string, o?: { onText?: (t: { text: string }) => void; signal?: AbortSignal }) => Promise<{ text: string }>;

const S: App = { a: null as never, b: null, fork: null, year: 0, screen: 'world', layer: 'political', pick: { civ: -1, town: -1 }, tech: -1, metric: 'pop', hist: { kind: 'all', w: 3, mine: false }, open: '', tool: null, ai: false, canSave: false, voice: null, luck: null, city: null };
/** Without WebGL there is nothing to show, so say so instead of loading forever. */
function makeStage(): Stage { try { return new Stage($<HTMLCanvasElement>('#globe')); } catch (e) { $('#cover p').textContent = 'This world is drawn in 3D, and this browser has WebGL turned off. Turn on hardware acceleration or open the page in another browser.'; $<HTMLElement>('#cover i').style.display = 'none'; throw e; } }
const stage = makeStage(), town = new CityScene(stage), PACE = [3, 8, 24, 80], panel = $('#panel'), body = $('#body'), RATES = [2, 10, 40, 150];
let rate = 1, playing = false as boolean, busy = false as boolean, want = 0, stopAt = Infinity, sideB = false, dirty = true, intro = 0, sample: Sample | null = null, downloads: { save(f: { filename: string; data: string }): Promise<unknown> } | null = null, epoch = 0;
const cur = () => (sideB && S.b ? S.b : S.a), last = () => (S.b ? Math.max(S.b.head, S.fork!.year) : S.a.head);
/** Wait until no request to the simulation is in flight. */
const idle = async () => { while (busy) await new Promise(r => setTimeout(r, 15)); };
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage may be off */ } } };

function toast(t: string, ms = 4200) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), ms) as unknown as number; } toast.t = 0;

// ------------------------------------------------------------------- timelines
function makeTL(host: Host, rel: Relief, cfg: WorldConfig, cmds: Command[], side: 'a' | 'b'): TL { const el = $(`#tags-${side}`); el.replaceChildren(); return { host, world: new GlobeWorld(rel, el), view: null, events: [], series: { years: [], world: [], civ: {} }, cfg, cmds, head: 0, sub: 0 }; }
async function pull(t: TL, year: number, ms: number, mark = false): Promise<number> {
  const r = await t.host.ask('view', { m: 'go', year, pick: S.pick, ev: t.events.length, rows: t.series.years.length, ms, mark }); return absorb(t, r.view); }
/** Take in a view and the history that came with it. */
function absorb(t: TL, v: View): number {
  const fresh = t.events.length === v.evFrom ? v.events : [];
  for (const e of fresh) t.events.push(e); if (t.series.years.length === v.series.from) { for (const y of v.series.years) t.series.years.push(y); for (const y of v.series.world) t.series.world.push(y); for (const k in v.series.civ) { const s = v.series.civ[k], o = (t.series.civ[k as unknown as number] ??= { from: s.from, rows: [] }); for (const q of s.rows) o.rows.push(q); } }
  t.view = v; t.head = v.head; if (v.year === v.head) t.sub = v.sub; return v.year;
}
/** Bring every timeline to `year` and redraw. */
async function show(year: number, ms = 90) {
  busy = true; const e = epoch, was = S.year; try {
    const ts = S.b ? [S.a, S.b] : [S.a], got = await Promise.all(ts.map(t => pull(t, year, ms))); if (e !== epoch) return; let y = Math.min(...got); if (S.b && got[0] !== got[1]) await Promise.all(ts.map((t, i) => (got[i] !== y ? pull(t, y, ms) : 0)));
    S.year = y; for (const t of ts) { t.world.layer = S.layer; t.world.update(t.view!); } if (S.pick.town >= 0 && !cur().view!.towns.some(x => x.id === S.pick.town)) S.pick.town = -1; if (y > was && y - was < 400) flash(cur(), was, y); dirty = true;
  } catch (x) { if (e === epoch) { playing = false; toast(x instanceof Error ? x.message : 'The simulation stopped. Reload the page to restart it.', 9000); } } finally { if (e === epoch) busy = false; }
}
/** Rings on the globe and lines in the ticker for what just happened. */
function flash(t: TL, from: number, to: number) { const cells = new Map(t.view!.towns.map(x => [x.id, x.cell])); let n = 0; for (let i = t.events.length - 1; i >= 0 && n < 5; i--) { const e = t.events[i]; if (e.y > to) continue; if (e.y <= from) break; if (e.w < 3 || !cells.has(e.s)) continue; t.world.ping(cells.get(e.s)!, ['war', 'split', 'fall', 'revolt', 'plague', 'disaster'].includes(e.k) ? '#ff6b4a' : '#ffe2a0'); n++; } }
const go = (y: number) => { want = Math.max(0, y); };
function play(on: boolean) { playing = on; if (on) want = S.year; $('#play').innerHTML = icon(on ? 'pause' : 'play'); $('#play').setAttribute('aria-label', on ? 'Pause' : 'Play'); }

async function open(ask: { cfg: WorldConfig; cmds: Command[] } | { code: string }, opts: { to?: number; intro?: boolean } = {}) {
  if (S.city) leave(false); epoch++; busy = true; play(false); const e = epoch; cover('Raising mountains…');
  try {
    const host = new Host(), r = await host.ask('ready', 'code' in ask ? { m: 'load', code: ask.code } : { m: 'new', ...ask }); if (e !== epoch) { host.end(); return; }
    S.b?.host.end(); S.b?.world.dispose(); S.a?.host.end(); S.a?.world.dispose(); const rel = new Relief(r.planet); Object.assign(S, { b: null, fork: null, luck: null, voice: null, open: '', tech: -1, year: 0, pick: { civ: -1, town: -1 } }); sideB = false; S.a = makeTL(host, rel, r.cfg, r.cmds, 'a'); stage.worlds = [S.a.world]; sides(); document.title = 'Civilization Architect';
    const to = opts.to ?? r.year; for (let y = 0; y < to; ) { y = await pull(S.a, to, 220); if (e !== epoch) return; cover(`Replaying history: year ${yr(y)} of ${yr(to)}`, y / to); }
    if (to === r.year && r.cmds.some(c => c.t === 'city' && c.y === to)) await host.ask('done', { m: 'settle', sub: r.sub });
    if (r.mark && to === r.year && to > 0) { await pull(S.a, to, 0, true); toast(S.a.view!.mark === r.mark ? `Replayed ${yr(to)} years. The fingerprint matches the original exactly.` : 'Replayed, but the fingerprint differs from the original. The code may have been edited.', 6000); }
    busy = false; await show(to); const first = S.a.view!.civs.find(c => c.alive); if (first) { const cell = S.a.view!.towns.find(t => t.id === first.capital)?.cell; if (cell !== undefined) stage.fly(cell, 2.7, rel); } cover(''); want = S.year; if (opts.intro) { intro = 1; play(true); }
  } catch (x) { if (e === epoch) { busy = false; cover(''); toast(x instanceof Error ? x.message : String(x), 9000); if (!S.a) await open({ cfg: DEFAULT_CONFIG, cmds: [] }, { intro: true }); } }
}
function cover(t: string, f = 0) { const c = $('#cover'); c.hidden = !t; $('#cover p').textContent = t; $<HTMLElement>('#cover b').style.width = `${f * 100}%`; }

async function fork(year: number, cmds: Command[], label: string, run = true) {
  if (S.b) { toast('Two timelines are already open. Keep or discard the what-if first.'); return; }
  play(false); epoch++; busy = true; const e = epoch; cover('Splitting time…');
  try {
    const { seed } = await S.a.host.ask('seed', { m: 'fork', year, cmds: [] }), host = new Host(), all = { ...seed, cmds: [...seed.cmds, ...cmds] }; const base = structuredClone(seed); const r = await host.ask('ready', { m: 'adopt', seed: all }); if (e !== epoch) return;
    S.fork = { year, label, seed: base, na: seed.cmds.length }; S.luck = null; S.b = makeTL(host, S.a.world.rel, r.cfg, r.cmds, 'b'); stage.worlds = [S.a.world, S.b.world]; sideB = true; S.screen = 'analytics'; S.voice = null; sides(); cover(''); busy = false; S.year = year; want = year; await show(year, 400); rate = Math.max(rate, 1); play(run); toast(`Year ${yr(year)}: time splits. ${label}.`, 5000);
  } catch (x) { busy = false; cover(''); toast(x instanceof Error ? x.message : String(x)); }
}
function endFork(keep: boolean) { if (!S.b) return; epoch++; busy = false; const y = S.year, gone = keep ? S.a : S.b, stay = keep ? S.b : S.a; gone.host.end(); gone.world.dispose(); if (keep) { const el = $('#tags-a'); stay.world.dispose(); el.replaceChildren(); $('#tags-b').replaceChildren(); stay.world = new GlobeWorld(stay.world.rel, el); } S.a = stay; S.b = null; S.fork = null; S.luck = null; sideB = false; stage.worlds = [S.a.world]; sides(); want = y; void show(y); toast(keep ? 'The what-if is now the history of this world.' : 'Back to the original history.'); }
function sides() { document.body.classList.toggle('two', !!S.b); $('#side-b').textContent = S.b ? `What if: ${S.fork!.label}` : ''; pads(); }

/** Apply commands now, or branch if this moment is already in the past. */
async function intervene(cmds: (Command | Omit<Command, 'y'>)[], label: string) {
  const list = cmds.map(c => ({ ...c, y: S.year + 1 }) as Command), t = cur();
  if (!S.b && S.year < S.a.head) return fork(S.year, list, label);
  if (S.year < t.head || (S.b && t === S.a)) { toast(t === S.a ? 'The original history is fixed while a what-if is open. Click the what-if globe to act there.' : `Move to year ${yr(t.head)}, the latest year, to act.`); return; }
  await idle(); busy = true; try { t.cmds.push(...(await t.host.ask('done', { m: 'command', cmds: list })).cmds); } finally { busy = false; } want = S.year + 1; await show(want); toast(`${label}.`);
}

async function luckTest() {
  const f = S.fork!, years = Math.max(100, S.year - f.year), total = 8, n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)), hosts = Array.from({ length: n }, () => new Host()), jobs = Array.from({ length: total }, (_, i) => i + 1); play(false); S.luck = { rows: [], total, years }; dirty = true; const L = S.luck, focus = Math.max(0, forkCiv()), a = S.a.cmds.slice(f.na), b = S.b!.cmds.slice(f.na);
  await Promise.all(hosts.map(async h => { for (let rep = jobs.shift(); rep !== undefined && S.luck === L; rep = jobs.shift()) { const r = await h.ask('luck', { m: 'luck', seed: f.seed, a, b, years, rep, focus }); L.rows.push({ a: r.a, b: r.b }); dirty = true; } h.end(); }));
}
const forkCiv = () => { const c = S.b?.cmds.find(x => x.y === S.fork!.year + 1); if (!c) return S.pick.civ; if ('civ' in c) return c.civ; if (c.t === 'relation') return c.a; if (c.t === 'city') return S.b!.view!.towns.find(t => t.id === c.town)?.civ ?? 0; if (c.t === 'block') return Number(c.key.split(':')[1]) || 0; if (c.t === 'disaster') return S.b!.view!.towns.find(t => t.id === c.town)?.civ ?? 0; return S.pick.civ; };

// ------------------------------------------------------------------- street view
/** Go down into a town. `plan` 1 takes it over as it stands, 0 clears the ground, undefined means it is already yours. */
async function enter(id: number, plan?: number) {
  await idle(); const t = cur(), x = t.view!.towns.find(q => q.id === id); if (!x) return; play(false); intro = 0; const own = t.view!.cities.includes(id), order = (y: number, k: number): Command => ({ t: 'city', y, k, town: id, a: ['charter', plan ?? 1] });
  if (S.b && t === S.a) { toast('The original history is fixed while a what-if is open. Click the what-if globe to act there.'); return; }
  if (S.year < t.head) { if (own) await show(t.head); else if (S.b) { toast(`Move to year ${yr(t.head)}, the latest year, to act.`); return; } else { await fork(S.year, [order(S.year, 0)], `you govern ${x.name}`, false); if (!S.b) return; } } else if (!own) { busy = true; cover(plan ? `Surveying ${x.name}…` : 'Pegging out the ground…'); try { t.cmds.push(...(await t.host.ask('done', { m: 'command', cmds: [order(0, 0)] })).cmds); } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { busy = false; cover(''); } }
  const u: CityState = { town: id, v: null, cat: 'roads', tab: 'town', sel: -1, armed: -1, road: 1, svc: 'well', overlay: '', toast: cur().events.length }; S.city = u; if (!(await pullCity(0)) || !u.v) { S.city = null; toast('This town cannot be governed.'); return; }
  document.body.classList.add('city'); stage.off = true; $('#hover').hidden = true; town.enter(cur().world.rel.p, cur().cfg.seed, u.v, cur().view!); arm(-1); body.scrollTop = 0; pads(); dirty = true;
}
function leave(redraw = true) { if (!S.city) return; const id = S.city.town; play(false); S.city = null; town.leave(); stage.off = false; document.body.classList.remove('city'); $('#hover').hidden = true; const t = cur(), c = t.view?.towns.find(x => x.id === id); if (c) { S.pick = { civ: c.civ, town: id }; S.screen = 'people'; } body.scrollTop = 0; pads(); dirty = true; want = S.year; if (redraw) void show(S.year); }
/** Advance the town by some ticks and take in how it stands. */
async function pullCity(n: number): Promise<boolean> {
  const u = S.city!, t = cur(), e = epoch; busy = true; try {
    const { at } = await t.host.ask('city', { m: 'city', town: u.town, n, ms: 70, seen: u.v ? u.v.year : -1, pick: S.pick, ev: t.events.length, rows: t.series.years.length }); if (e !== epoch || S.city !== u) return false; if (!at) { busy = false; if (u.v) { leave(); toast('The town is no more. Its people have gone.'); } return false; }
    if (at.view) absorb(t, at.view); t.head = at.head; t.sub = at.sub; S.year = want = at.year; const was = u.v; u.v = at; if (was && town.on) town.show(t.world.rel.p, t.cfg.seed, at, t.view!); if (!at.city.b.some(b => b.id === u.sel)) u.sel = town.sel = -1;
    for (; u.toast < t.events.length; u.toast++) { const v = t.events[u.toast]; if (v.s === u.town && (v.k === 'city' || v.k === 'plague' || v.k === 'disaster' || v.k === 'famine')) toast(v.txt, 5200); } dirty = true; return true;
  } catch (x) { play(false); toast(x instanceof Error ? x.message : String(x), 9000); return false; } finally { if (e === epoch) busy = false; }
}
async function order(...a: (number | string)[]) { await idle(); const u = S.city; if (!u) return; const t = cur(); busy = true; try { t.cmds.push(...(await t.host.ask('done', { m: 'command', cmds: [{ t: 'city', y: 0, k: 0, town: u.town, a }] })).cmds); } finally { busy = false; } await pullCity(0); }
/** Pick up a tool: -1 nothing, -2 street, -3 paved street, -9 remove, otherwise a building. */
function arm(n: number, move = -1) { const u = S.city; if (!u) return; u.armed = n; const t: Tool = move >= 0 ? { k: 'move', id: move, t: n } : n === -1 ? { k: 'none' } : n === -9 ? { k: 'clear' } : n < -1 ? { k: 'road', kind: -1 - n } : n === BI.house ? { k: 'homes' } : { k: 'build', t: n }; if (n !== -1) { u.sel = town.sel = -1; } document.body.classList.toggle('tool', n !== -1); town.setTool(t); dirty = true; }
async function cityAct(k: string, x: string, z: string, rest: string): Promise<boolean> {
  const u = S.city!, t = cur(); if (k === 'cat') { u.cat = x; arm(x === 'clear' ? -9 : x === 'homes' ? BI.house : x === 'roads' ? -2 : -1); $('#tray').scrollLeft = 0; } else if (k === 'arm') arm(u.armed === +x ? -1 : +x); else if (k === 'road') arm(u.armed === -1 - +x ? -1 : -1 - +x); else if (k === 'clear') arm(u.armed === -9 ? -1 : -9); else if (k === 'tab') { u.tab = x as CityState['tab']; body.scrollTop = 0; } else if (k === 'pick') { u.sel = town.sel = +x; town.setOverlay(u.overlay); }
  else if (k === 'over') { u.overlay = rest as Overlay; u.tab = 'maps'; town.setOverlay(u.overlay); } else if (k === 'hold') await order('hold', +x, +z); else if (k === 'open') await order('on', +x, +z); else if (k === 'move') { const b = u.v!.city.b.find(q => q.id === +x); if (b) arm(b.t, b.id); } else if (k === 'gone') { const b = u.v!.city.b.find(q => q.id === +x); if (b) await order('d', b.x, b.y, b.x, b.y); } else if (k === 'grant') await order('grant');
  else if (k === 'lane') { const v = (q: string) => +$<HTMLInputElement>(q).value; await order('lane', v('#lt'), v('#lg'), v('#ln')); } else if (k === 'unlane') await order('lane', +x, +z, 0); else return false; void t; dirty = true; return true;
}
function wireCity() {
  $('#back').addEventListener('click', () => leave()); $('#undo').addEventListener('click', () => void order('undo')); $('#tray').addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('[data-act]'); if (b) void onAct(b.dataset.act!); }); $('#spinl').addEventListener('click', () => town.turn(-Math.PI / 4)); $('#spinr').addEventListener('click', () => town.turn(Math.PI / 4));
  town.onOrder = a => { const move = a[0] === 'm'; void order(...a); if (move) arm(-1); }; town.onCancel = () => arm(-1); town.onPick = b => { const u = S.city!; u.sel = town.sel = b ? b.id : -1; if (b) body.scrollTop = 0; dirty = true; };
  town.onHint = (h, x, y) => { const tip = $('#hover'), v = S.city?.v; if (!h || !v) { tip.hidden = true; return; } const id = /^b(\d+)$/.exec(h), vein = /^v(\d+)$/.exec(h), b = id && v.city.b.find(q => q.id === +id[1]); tip.textContent = b ? `${BT[b.t].name}${b.t === BI.house ? `, ${Math.round(b.p)} people` : `: ${STATUS[b.s].toLowerCase()}`}` : vein ? `${DEPOSITS[+vein[1]]} in the ground` : h; tip.hidden = false; const o = stage.r.domElement.getBoundingClientRect(); tip.style.transform = `translate(${Math.min(o.left + x + 16, innerWidth - 250)}px,${o.top + y + 16}px)`; };
  panel.addEventListener('change', e => { const t = e.target as HTMLInputElement, u = S.city, d = t.dataset; if (!u?.v) return; if (d.city === 'tax') void order('tax', +t.value / 100); else if (d.city) void order(d.city, t.checked ? 1 : 0); else if (d.trade) { const g = +d.trade, m = +t.value; void order('trade', g, m, m === 2 ? Math.min(u.v.city.trade[g][1], Math.round(u.v.cap * 0.5)) : u.v.city.trade[g][1]); } else if (d.level) void order('trade', +d.level, u.v.city.trade[+d.level][0], Math.max(0, Math.round(+t.value) || 0)); else return; t.blur(); });
  window.addEventListener('keydown', e => { if (!S.city || (e.target as Element).closest('input,select,textarea,dialog')) return; if (e.key === 'Escape') { if (S.city.armed !== -1) arm(-1); else if (S.city.sel >= 0) { S.city.sel = town.sel = -1; dirty = true; } } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); void order('undo'); } });
}
let owed = 0;
function paintCity(now: number) {
  const u = S.city!, v = u.v!; if (!dirty || now - lastDraw < (playing ? 200 : 30)) return; dirty = false; lastDraw = now; $('#year').textContent = yr(v.year); $('#era').textContent = `${SEASONS[Math.min(3, Math.floor((v.sub * 4) / TICKS))]}, ${ERAS[v.civ.era].toLowerCase()} age`; $('#back b').textContent = v.town.name; $<HTMLButtonElement>('#undo').disabled = !v.city.undo.length; document.querySelectorAll<HTMLElement>('#rates [data-r]').forEach(b => b.classList.toggle('on', +b.dataset.r! === rate));
  patch($('#rail'), RAIL.map(([k, n]) => `<button type="button" data-act="cat:${k}" class="${k === u.cat ? 'on' : ''}">${icon(k)}<span>${n}</span></button>`).join('')); patch($('#tray'), tray(v, u)); patch($('#cstats'), stats(v)); patch($('#goal'), goal(v)); $('#head h2').textContent = v.town.name; patch(body, cityPanel(asSim(cur().world.rel.p, cur().cfg.seed, v, cur().view!), v, u, Math.max(240, body.clientWidth - 36)));
}

// ------------------------------------------------------------------- saves
async function saveCode(): Promise<string> { const t = cur(); await idle(); busy = true; try { const y = S.year; await pull(t, t.head, 0, true); const c = encode({ cfg: t.cfg, cmds: t.cmds, year: t.head, mark: t.view!.mark, sub: t.sub }); await pull(t, y, 90); return c; } finally { busy = false; } }
interface Slot { name: string; year: number; code: string; at: number }
const slots = (): Slot[] => { try { return JSON.parse(store.get('ca.slots') ?? '[]'); } catch { return []; } };

// ------------------------------------------------------------------- the historian
function record(civ: number, upTo: number, n: number): HistoryEvent[] { const es = cur().events.filter(e => e.y <= upTo && (civ < 0 || e.c.includes(civ)) && e.k !== 'economy'); return [...es].sort((a, b) => b.w - a.w || b.y - a.y).slice(0, n).sort((a, b) => a.y - b.y); }
function facts(civ: number) {
  const t = cur(), v = t.view!, c = v.civs[civ], brief = (id: number) => { const q = v.civs[id]; return { name: q.name, people: q.adj, founded: q.born, ended: q.alive ? null : q.end, government: GOVS[q.gov].name, age: ERAS[q.era], population: big(q.pop), settlements: q.towns, happiness: Math.round(q.happy), literacy: +q.school.toFixed(2), politicalStress: +q.psi.toFixed(2), inequality: +q.gini.toFixed(2), religion: v.faiths[q.faith].name, ruler: q.ruler.name, laws: LAWS.map((l, k) => `${l.name}: ${l.opts[q.laws[k]]}`) }; };
  return { year: S.year, world: { population: big(v.world.pop), warmingC: +v.warm.toFixed(1), civilizations: v.civs.filter(x => x.alive).length }, subject: c ? brief(civ) : null, largest: v.civs.filter(x => x.alive).sort((a, b) => b.pop - a.pop).slice(0, 6).map(x => brief(x.id)), relations: c ? v.rels.filter(r => r.a === civ || r.b === civ).map(r => ({ with: v.civs[r.a === civ ? r.b : r.a].name, opinion: Math.round(r.view), atWar: !!r.war, over: r.war ? r.cause : undefined, allied: !!r.ally })) : [], record: record(civ, S.year, 70).map(e => ({ year: e.y, event: e.txt, causes: e.why.map(w => w.join(': ')) })) };
}
/** The chronicle without a language model: the weightiest events, century by century. */
function compile(civ: number): string { const es = record(civ, S.year, 26); if (!es.length) return 'The record is still empty.'; const out: string[] = []; let span = -1, line: string[] = []; const W = Math.max(100, Math.ceil(S.year / 7 / 50) * 50); for (const e of es) { const k = Math.floor(e.y / W); if (k !== span) { if (line.length) out.push(line.join(' ')); line = [`Years ${yr(k * W + (k ? 0 : 1))} to ${yr((k + 1) * W)}.`]; span = k; } line.push(`${e.txt.replace(/\.$/, '')} (${yr(e.y)}).`); } out.push(line.join(' ')); return out.join('\n'); }
let abort: AbortController | null = null;
async function tell(kind: 'chronicle' | 'ask' | 'ruler', q = '') {
  const civ = kind === 'ruler' || S.hist.mine ? S.pick.civ : -1, c = S.pick.civ >= 0 ? cur().view!.civs[S.pick.civ] : null, title = kind === 'ruler' && c ? c.ruler.name : kind === 'ask' ? q : ''; abort?.abort(); abort = new AbortController(); const V: NonNullable<App['voice']> = { kind, title, text: '', busy: true, civ: S.pick.civ }; S.voice = V; dirty = true; if (kind !== 'ruler') play(false);
  if (!sample) { V.text = compile(civ); V.busy = false; dirty = true; return; }
  const rule = 'Use only the JSON record below. Do not invent names, dates, numbers, battles or causes. If the record does not answer something, say so plainly. Plain prose, no headings, no lists, no markdown.', data = `\n\nRECORD\n${JSON.stringify(facts(kind === 'ask' ? S.pick.civ : civ))}`;
  const ask = kind === 'chronicle' ? `You are the historian of a simulated world. Write its chronicle in three or four short paragraphs, about 220 words, with cause and consequence rather than a list of events. ${rule}${data}` : kind === 'ruler' && c ? `Speak in the first person as ${c.ruler.name}, ${GOVS[c.gov].ruler} of ${c.name}, in year ${S.year}. Character, each 0 to 1: ${TRAITS.map((t, i) => `${t} ${c.ruler.traits[i].toFixed(2)}`).join(', ')}. In about 110 words say how your country stands, what you fear and what you mean to do, in a voice that fits that character. ${rule}${data}` : `You are the historian of a simulated world. Answer this question in at most 130 words, naming the measured causes: "${q.slice(0, 400)}" ${rule}${data}`;
  try { const r = await sample(ask, { signal: abort.signal, onText: ({ text }) => { if (S.voice === V) { V.text = text; dirty = true; } } }); V.text = r.text; } catch (x) { const code = (x as { code?: string }).code; if (S.voice !== V) return; if (code === 'not_granted') { S.ai = false; sample = null; V.text = compile(civ); } else V.text = code === 'rate_limited' ? 'You have reached your Claude limit for now. Try again later.' : V.text || 'Claude did not answer. Try again.'; } V.busy = false; dirty = true;
}
function csv(): string { const t = cur(), v = t.view!, rows = [['civilization_id', 'civilization', 'year', ...CIV_METRICS].join(',')]; for (const k in t.series.civ) { const s = t.series.civ[k]; s.rows.forEach((r, i) => rows.push([k, v.civs[+k].name, t.series.years[s.from + i], ...r].join(','))); } return rows.join('\n'); }

// ------------------------------------------------------------------- input
function selectCiv(id: number, fly = true) { S.pick = { civ: id, town: -1 }; const v = cur().view!, c = v.civs[id]; if (fly && c?.alive) { const p = v.towns.find(t => t.id === c.capital); if (p) stage.fly(p.cell, Math.min(stage.alt, 1.5), S.a.world.rel); } if (S.screen === 'world') S.screen = 'people'; void refresh(); }
async function refresh() { for (const t of S.b ? [S.a, S.b] : [S.a]) t.world.select(S.pick.civ, S.pick.town); dirty = true; if (!busy && !playing) await show(S.year); }
async function onAct(s: string) {
  if (S.city) { const [k, x, z] = s.split(':'); if (await cityAct(k, x, z, s.slice(k.length + 1))) return; }
  const [k, x, z] = s.split(':'), c = S.pick.civ, v = cur().view!, name = c >= 0 ? v.civs[c].name : '';
  if (k === 'enter') { await enter(+x, z === undefined ? undefined : +z); return; }
  if (k === 'layer') { S.layer = x as Layer; void show(S.year); } else if (k === 'civ') selectCiv(+x); else if (k === 'town') { S.pick.town = +x; const t = v.towns.find(q => q.id === +x); if (t) stage.fly(t.cell, Math.min(stage.alt, 0.5)); void refresh(); }
  else if (k === 'tool') { S.tool = x === 'settle' ? { kind: 'settle' } : x === 'colony' ? { kind: 'colony' } : null; } else if (k === 'hk') S.hist.kind = x; else if (k === 'tech') S.tech = +x;
  else if (k === 'teach') await intervene([{ t: 'tech', civ: c, tech: +x, on: z === '1' }], z === '1' ? `${name} learns ${TECHS[+x].name.toLowerCase()}` : `${name} forgets ${TECHS[+x].name.toLowerCase()}`);
  else if (k === 'gift') await intervene([{ t: 'gift', civ: c, amount: 1 }], `The treasury of ${name} overflows`); else if (k === 'ruler') await intervene([{ t: 'ruler', civ: c, act: x as 'die' }], x === 'die' ? `${v.civs[c].ruler.name} dies suddenly` : x === 'saint' ? `A wise ruler comes to ${name}` : `A tyrant comes to ${name}`);
  else if (k === 'gov') await intervene([{ t: 'pin', civ: c, field: 'gov', value: +x, years: 80 }], `${name} becomes a ${GOVS[+x].name.toLowerCase()} for 80 years`); else if (k === 'law') await intervene([{ t: 'pin', civ: c, field: `law.${x}`, value: +z, years: 80 }], `${LAWS[+x].name} law in ${name}: ${LAWS[+x].opts[+z].toLowerCase()}, for 80 years`);
  else if (k === 'free') await intervene([{ t: 'pin', civ: c, field: x, value: 0, years: 0 }], `${name} decides for itself again`); else if (k === 'rel') { const o = v.civs[+x].name; await intervene([{ t: 'relation', a: c, b: +x, to: z as 'war' }], z === 'war' ? `${name} attacks ${o}` : z === 'peace' ? `${name} and ${o} make peace` : `${name} and ${o} become allies`); }
  else if (k === 'strike') { const t = v.towns.find(q => q.id === S.pick.town); if (t) await intervene([{ t: 'disaster', kind: x as 'quake', town: t.id }], `${{ quake: 'An earthquake strikes', flood: 'A flood strikes', drought: 'Drought strikes', plague: 'Plague strikes', volcano: 'A volcano erupts near' }[x]} ${t.name}`); }
  else if (k === 'ev') S.open = S.open === x ? '' : x; else if (k === 'seek') { play(false); go(+x); } else if (k === 'show' || k === 'undo') { const e = cur().events.find(q => q.id === x); if (!e) return; if (k === 'show') { const t = v.towns.find(q => q.id === e.s); if (t) stage.fly(t.cell, 0.6); else toast('That settlement no longer exists. Go to that year to see it.'); } else await fork(e.y - 1, [{ y: e.y, t: 'block', key: e.key!, years: 80 }], `“${e.txt.replace(/\.$/, '')}” never happened`); }
  else if (k === 'ai') void tell(x as 'ruler'); else if (k === 'keep') endFork(true); else if (k === 'drop') endFork(false); else if (k === 'luck') void luckTest();
  else if (k === 'csv') { const d = csv(); if (downloads) downloads.save({ filename: `${S.a.cfg.name.toLowerCase().replace(/\W+/g, '-')}.csv`, data: d }).catch(() => toast('The download was cancelled.')); else navigator.clipboard.writeText(d).then(() => toast('Copied as CSV.'), () => toast('The browser refused to copy.')); } else if (k === 'screen') { S.screen = x as Screen; body.scrollTop = 0; }
  dirty = true;
}
function wire() {
  const click = (e: Event) => { const b = (e.target as Element).closest<HTMLElement>('[data-act]'); if (b) { e.preventDefault(); void onAct(b.dataset.act!); } };
  panel.addEventListener('click', click); $('#rail').addEventListener('click', click); $('#ticker').addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('[data-ev]'); if (b) { S.screen = 'history'; S.open = b.dataset.ev!; S.hist = { kind: 'all', w: Math.min(S.hist.w, 3), mine: false }; body.scrollTop = 0; void onAct(`show:${b.dataset.ev}`); } });
  panel.addEventListener('change', e => { const t = e.target as HTMLInputElement, s = t.dataset.set, tool = t.dataset.tool; if (s === 'tax') void intervene([{ t: 'pin', civ: S.pick.civ, field: 'tax', value: +t.value / 100, years: 80 }], `Taxes in ${cur().view!.civs[S.pick.civ].name} are set to ${t.value}% for 80 years`); else if (s?.startsWith('budget')) void intervene([{ t: 'pin', civ: S.pick.civ, field: s, value: +t.value / 100, years: 80 }], 'The budget changes for 80 years'); else if (s === 'hm') S.hist.mine = t.checked; else if (tool === 'deposit') S.tool = t.value ? { kind: 'deposit', dep: +t.value } : null; else if (tool === 'metric') S.metric = t.value; t.blur(); dirty = true; });
  panel.addEventListener('input', e => { const t = e.target as HTMLInputElement; if (t.dataset.set === 'hw') { S.hist.w = 6 - +t.value; dirty = true; } else if (t.type === 'range') { const o = t.parentElement!.querySelector('output'); if (o) o.textContent = `${t.value}%`; } });
  panel.addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#ask'), q = i.value.trim(); if (q) { i.value = ''; void tell('ask', q); } }); chartHover(panel, $('#tip'));
  $('#civs').addEventListener('change', e => { const id = +(e.target as HTMLSelectElement).value; (e.target as HTMLElement).blur(); selectCiv(id); });
  $('#play').addEventListener('click', () => { intro = 0; play(!playing); }); $('#rates').addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('[data-r]'); if (b) { rate = +b.dataset.r!; intro = 0; play(true); dirty = true; } }); $('#now').addEventListener('click', () => { play(false); go(last()); }); wireCity();
  $('#whatif').addEventListener('click', () => { if (S.b) { S.screen = 'analytics'; dirty = true; } else void fork(S.year, [], 'your own changes'); }); $('#zin').addEventListener('click', () => (S.city ? town.zoom(0.75) : stage.zoom(0.7))); $('#zout').addEventListener('click', () => (S.city ? town.zoom(1.33) : stage.zoom(1.45))); for (const q of ['a', 'b']) $(`#side-${q}`).addEventListener('click', () => { sideB = q === 'b'; void refresh(); });
  const strip = $('#strip'); let drag = false; const at = (e: PointerEvent) => { const b = strip.getBoundingClientRect(); go(Math.min(last(), Math.round(((e.clientX - b.left) / b.width) * domain()[1]))); }; strip.addEventListener('pointerdown', e => { drag = true; intro = 0; play(false); strip.setPointerCapture(e.pointerId); at(e); }); strip.addEventListener('pointermove', e => { if (drag) at(e); }); strip.addEventListener('pointerup', () => (drag = false)); strip.addEventListener('pointercancel', () => (drag = false));
  strip.addEventListener('keydown', e => { const d = { ArrowLeft: -10, ArrowRight: 10, PageUp: 100, PageDown: -100, Home: -1e9, End: 1e9 }[e.key]; if (d) { e.preventDefault(); play(false); go(Math.max(0, Math.min(last(), S.year + d))); } });
  window.addEventListener('keydown', e => { if (e.key === ' ' && !(e.target as Element).closest('input,button,select,textarea,a,dialog')) { e.preventDefault(); intro = 0; play(!playing); } if (e.key === 'Escape' && S.tool) { S.tool = null; dirty = true; } });
  stage.onPick = (cell, k) => { intro = intro && 0; if (S.b) sideB = k === 1; const v = cur().view; if (!v || cell < 0) return; if (S.tool) { const t = S.tool, land = S.a.world.rel.p.land[cell]; if (!land) { toast('That is water. Choose land.'); return; } if (t.kind !== 'deposit' && v.owner[cell] >= 0) { toast('Someone lives there already. Choose empty land.'); return; } S.tool = null; if (t.kind === 'colony') { void intervene([{ t: 'colony', civ: S.pick.civ, cell }], `Settlers of ${v.civs[S.pick.civ].name} set out`); return; } void intervene([t.kind === 'settle' ? { t: 'settle', cell, pop: 1500 } : { t: 'deposit', cell, dep: t.dep }], t.kind === 'settle' ? 'A new people arrives' : `${DEPOSITS[t.dep]} appears in the ground`); return; } const o = v.owner[cell], t = v.towns.find(x => x.id === o); if (t) { S.pick = { civ: t.civ, town: t.id }; if (S.screen === 'world') S.screen = 'people'; body.scrollTop = 0; } else S.pick.town = -1; void refresh(); };
  stage.onHover = (cell, k, x, y) => { const tip = $('#hover'), t = S.b && k ? S.b : S.a, v = t?.view; if (cell < 0 || !v) { tip.hidden = true; return; } const p = S.a.world.rel.p, o = v.towns.find(q => q.id === v.owner[cell]), c = o && v.civs[o.civ], dep = v.dep[cell]; tip.innerHTML = o && c ? `<b>${esc(o.name)}</b> <span>${esc(c.name)}</span><br>${big(o.kids + o.adults + o.elders)} people${dep ? `, ${DEPOSITS[dep].toLowerCase()} here` : ''}` : p.land[cell] ? `Empty land${p.fert[cell] > 0.5 ? ', fertile' : ''}${p.river[cell] > 0 ? ', on a river' : ''}${dep ? `, ${DEPOSITS[dep].toLowerCase()} here` : ''}` : ''; tip.hidden = !tip.innerHTML; tip.style.transform = `translate(${Math.min(x + 14, stage.r.domElement.clientWidth - 210)}px,${y + 14}px)`; };
  window.addEventListener('resize', () => { pads(); dirty = true; }); worlds();
}

// ------------------------------------------------------------------- dialogs
function worlds() {
  const dlg = $<HTMLDialogElement>('#worlds'), f = $<HTMLFormElement>('#new'), PRE: Record<string, number[]> = { mixed: [], traders: [-0.4, 0.8, -0.1, -0.2, -0.1, 0.3], warriors: [0.9, 0.3, 0.1, 0, 0.5, -0.1], priests: [-0.2, -0.3, 0.9, 0.5, 0.4, -0.3], inventors: [-0.2, 0.5, -0.4, -0.3, -0.2, 0.9], commune: [-0.6, 0, 0, 0.9, -0.8, 0.1] };
  const num = (k: string) => +(f.elements.namedItem(k) as HTMLInputElement).value, txt = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).value.trim(), cfg = (): WorldConfig => { const s = txt('seed'), p = PRE[txt('culture')] ?? []; return { name: txt('name') || 'Unnamed world', seed: /^\d{1,9}$/.test(s) ? +s : seedFrom(s), size: num('size'), ocean: num('ocean') / 100, warmth: num('warmth'), wet: num('wet') / 100, relief: num('relief') / 100, peoples: num('peoples'), founders: num('founders'), pace: num('pace') / 100, conflict: num('conflict') / 100, hazard: num('hazard') / 100, ...(p.length ? { culture: p } : {}), ...(txt('people') ? { people: txt('people').slice(0, 24) } : {}) }; };
  let host: Host | null = null, t = 0, n = 0; const preview = async () => { host ??= new Host(); const k = ++n, r = await host.ask('planet', { m: 'planet', cfg: { ...cfg(), size: 22 } }); if (k !== n) return; const cv = $<HTMLCanvasElement>('#pre'), c = cv.getContext('2d')!, w = cv.width, h = cv.height, im = c.createImageData(w, h), rel = r.planet, col = ['#0f5c68', '#2b9a97', '#f4efe8', '#b7b39a', '#4f7d62', '#6b9c50', '#a8b65a', '#c6b36b', '#e8cd90', '#cdb058', '#2f7b4b', '#a78f80'].map(x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16))); let at = 0; const near = (x: number, y: number, z: number) => { for (;;) { let b = at, bd = rel.pos[at * 3] * x + rel.pos[at * 3 + 1] * y + rel.pos[at * 3 + 2] * z; for (let q = 0; q < 6; q++) { const j = rel.nbr[at * 6 + q]; if (j < 0) continue; const d = rel.pos[j * 3] * x + rel.pos[j * 3 + 1] * y + rel.pos[j * 3 + 2] * z; if (d > bd) { bd = d; b = j; } } if (b === at) return at; at = b; } }; for (let j = 0; j < h; j++) { const la = (0.5 - (j + 0.5) / h) * Math.PI; for (let i = 0; i < w; i++) { const lo = ((i + 0.5) / w - 0.5) * 6.2832, q = near(Math.sin(lo) * Math.cos(la), Math.sin(la), Math.cos(lo) * Math.cos(la)), o = (j * w + i) * 4, k2 = col[rel.biome[q]], sh = rel.land[q] ? 1 - rel.elev[q] * 0.3 : 1; im.data[o] = k2[0] * sh; im.data[o + 1] = k2[1] * sh; im.data[o + 2] = k2[2] * sh; im.data[o + 3] = 255; } } c.putImageData(im, 0, 0); };
  const outs = () => f.querySelectorAll<HTMLInputElement>('input[type=range]').forEach(i => { const o = i.parentElement!.querySelector('output'); if (o) o.textContent = i.dataset.unit === 'deg' ? `${+i.value > 0 ? '+' : ''}${i.value}°` : i.dataset.unit === 'n' ? yr(+i.value) : `${i.value}%`; });
  const list = () => { const s = slots(); $('#slots').innerHTML = s.length ? s.map((q, i) => `<li><button type="button" data-load="${i}"><b>${esc(q.name)}</b><span>year ${yr(q.year)}</span></button><button type="button" data-del="${i}" aria-label="Delete ${esc(q.name)}">${icon('close')}</button></li>`).join('') : '<li class="hint">Nothing saved yet. Saved worlds stay in this browser. Copy a code to keep one anywhere.</li>'; };
  f.addEventListener('input', () => { outs(); clearTimeout(t); t = setTimeout(() => void preview(), 220) as unknown as number; }); $('#dice').addEventListener('click', () => { (f.elements.namedItem('seed') as HTMLInputElement).value = String(Math.floor(Math.random() * 1e6)); void preview(); }); f.addEventListener('submit', e => { e.preventDefault(); dlg.close(); void open({ cfg: cfg(), cmds: [] }, { intro: true }); });
  $('#menu').addEventListener('click', () => { play(false); outs(); list(); dlg.showModal(); void preview(); }); dlg.addEventListener('close', () => { host?.end(); host = null; }); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); $('#shut').addEventListener('click', () => dlg.close());
  $('#save').addEventListener('click', async () => { const code = await saveCode(), s = slots(); s.unshift({ name: cur().cfg.name + (S.b && sideB ? ' (what if)' : ''), year: cur().head, code, at: s.length }); store.set('ca.slots', JSON.stringify(s.slice(0, 24))); list(); toast(slots()[0]?.code === code ? 'Saved in this browser.' : 'This browser blocks storage. Copy the code instead.'); });
  $('#copy').addEventListener('click', async () => { const code = await saveCode(); $<HTMLTextAreaElement>('#code').value = code; navigator.clipboard.writeText(code).then(() => toast(`Copied. ${code.length} characters hold all ${yr(cur().head)} years.`), () => toast('Select the code below and copy it.')); });
  $('#load').addEventListener('click', () => { const v = $<HTMLTextAreaElement>('#code').value; try { decode(v); } catch (x) { $('#codeerr').textContent = (x as Error).message; return; } $('#codeerr').textContent = ''; dlg.close(); void open({ code: v }); });
  $('#slots').addEventListener('click', e => { const b = e.target as Element, l = b.closest<HTMLElement>('[data-load]'), d = b.closest<HTMLElement>('[data-del]'), s = slots(); if (l) { dlg.close(); void open({ code: s[+l.dataset.load!].code }); } else if (d) { s.splice(+d.dataset.del!, 1); store.set('ca.slots', JSON.stringify(s)); list(); } });
}

// ------------------------------------------------------------------- drawing
const domain = (): [number, number] => [0, Math.max(500, Math.ceil((last() + 60) / 500) * 500)];
function pads() { const w = innerWidth, wide = w >= 900, r = panel.getBoundingClientRect(), f = $('#foot').getBoundingClientRect(); stage.pad = wide ? { l: 92, r: r.width + 12, t: S.b ? 96 : 60, b: 0 } : { l: 0, r: 0, t: S.b ? 92 : 56, b: 0 }; const H = Math.round(wide ? f.top : r.top); const cv = $('#globe'), y0 = S.city ? $('header').offsetHeight + (wide ? 0 : 34) : 0, x0 = S.city && wide ? 92 : 0; cv.style.height = `${H - y0}px`; cv.style.top = `${y0}px`; cv.style.left = `${x0}px`; cv.style.width = `${w - x0}px`; stage.resize(w - x0, H - y0); town.resize(w - x0, H - y0); town.pad = { l: 0, r: wide ? r.width + 12 : 0, t: 0, b: 0 }; // the canvas ends where opaque panels begin
  const a = stage.split(); ['a', 'b'].forEach((k, i) => { const e = $(`#side-${k}`); if (a[i]) { e.style.left = `${a[i].x + a[i].w / 2}px`; e.style.top = `${a[i].y - 34 + (i && a[1].y > a[0].y ? 34 : 0)}px`; e.style.maxWidth = `${a[i].w - 16}px`; } }); }
let lastDraw = 0, lastMap = 0, tick = 0;
function paint(now: number) {
  if (!S.a?.view || !dirty || now - lastDraw < (playing ? 160 : 30)) return; dirty = false; lastDraw = now; const t = cur(), v = t.view!, cs = v.civs.filter(c => c.alive).sort((a, b) => b.pop - a.pop), c = S.pick.civ >= 0 ? v.civs[S.pick.civ] : null;
  $('#year').textContent = yr(S.year); $('#era').textContent = `${ERAS[Math.max(0, ...cs.map(x => x.era))]} age`; $('#menu b').textContent = S.a.cfg.name; $('#now').hidden = S.year >= last(); document.querySelectorAll<HTMLElement>('#rates [data-r]').forEach(b => b.classList.toggle('on', +b.dataset.r! === rate)); $('#whatif').classList.toggle('on', !!S.b); document.body.classList.toggle('tool', !!S.tool); $('#side-a').classList.toggle('on', !sideB); $('#side-b').classList.toggle('on', sideB);
  patch($('#rail'), SCREENS.map(([k, n]) => `<button type="button" data-act="screen:${k}" class="${k === S.screen ? 'on' : ''}" ${k === S.screen ? 'aria-current="page"' : ''}>${icon(k)}<span>${n}</span></button>`).join(''));
  $('#head h2').textContent = SCREENS.find(s => s[0] === S.screen)![1]; const sel = $<HTMLSelectElement>('#civs'); sel.hidden = S.screen === 'world' || (S.screen === 'analytics' && !!S.b); patch(sel, `<option value="-1" ${!c ? 'selected' : ''}>${S.screen === 'history' || S.screen === 'environment' || S.screen === 'analytics' ? 'The whole world' : 'Choose a civilization'}</option>${c && !c.alive ? `<option value="${c.id}" selected>${esc(c.name)} (ended)</option>` : ''}${cs.map(x => `<option value="${x.id}" ${x.id === S.pick.civ ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}`); sel.style.borderColor = c ? HUES[c.hue] : '';
  patch(body, RENDER[S.screen](S, t, Math.max(240, body.clientWidth - 36))); const es: HistoryEvent[] = []; for (let i = t.events.length - 1; i >= 0 && es.length < 3; i--) { const e = t.events[i]; if (e.y <= S.year && e.y > S.year - 260 && e.w >= 3) es.unshift(e); } patch($('#ticker'), es.map(e => `<li id="k${e.id.replace('.', '_')}${t === S.b ? 'b' : ''}"><button type="button" data-ev="${e.id}"><time>${yr(e.y)}</time>${esc(e.txt)}</button></li>`).join(''));
  if (now - lastMap > 320 || !playing) { lastMap = now; map(); } cursor();
}
function map() { const d = domain(), o = { font: '"Alegreya Sans",sans-serif', ink: '#fbeedd', sel: S.pick.civ }; drawHistomap($<HTMLCanvasElement>('#hm-a'), S.a.series, S.a.view!.civs, S.a.events, d, o); if (S.b) drawHistomap($<HTMLCanvasElement>('#hm-b'), S.b.series, S.b.view!.civs, S.b.events, d, { ...o, from: S.fork!.year }); const step = [100, 250, 500, 1000].find(s => d[1] / s <= Math.max(3, innerWidth / 110)) ?? 1000; let s = ''; for (let y = step; y < d[1]; y += step) s += `<i style="left:${(100 * y / d[1]).toFixed(2)}%">${yr(y)}</i>`; patch($('#scale'), s); }
function cursor() { const f = S.year / domain()[1]; $('#cursor').style.left = `${f * 100}%`; const s = $('#strip'); s.setAttribute('aria-valuenow', String(S.year)); s.setAttribute('aria-valuemax', String(last())); $('#split').hidden = !S.b; if (S.b) $('#split').style.left = `${(100 * S.fork!.year) / domain()[1]}%`; }
function frame(now: number) {
  const dt = Math.min(0.1, (now - tick) / 1000); tick = now;
  if (S.city?.v && town.on) { town.running = playing; if (playing) { owed = Math.min(owed + PACE[rate] * dt, PACE[rate] * 0.8 + 1); if (!busy && owed >= 1) { const n = Math.floor(owed); owed -= n; void pullCity(n); } } else owed = 0; paintCity(now); town.draw(now); }
  else if (S.a?.view && !S.city) {
    if (playing) { let r = RATES[rate]; if (intro) { r = S.year < 900 ? 210 : (intro = 0, RATES[rate]); } want = Math.min(want + r * dt, S.year + Math.max(2, r * 0.6), stopAt); if (!busy && Math.floor(want) > S.year) void show(Math.floor(want)); }
    else if (!busy && Math.round(want) !== S.year && want >= 0) void show(Math.round(want), 160);
    if (S.b && $('#hm-b').clientHeight < 2) dirty = true; paint(now); stage.draw(now);
  }
  requestAnimationFrame(frame);
}

async function start(d: unknown) {
  wire(); play(false); pads(); new ResizeObserver(() => { pads(); dirty = true; }).observe(panel); requestAnimationFrame(frame);
  const code = (d as { code?: string } | undefined)?.code, saved = code ?? store.get('ca.last'); let ok = false; if (saved) try { decode(saved); ok = true; } catch { /* made by an older engine: start fresh */ }
  if (ok) await open({ code: saved! }); else await open({ cfg: DEFAULT_CONFIG, cmds: [] }, stage.still ? { to: 900 } : { intro: true });
  let kept = ''; const keep = () => { const t = S.a; if (!t?.view) return kept; kept = encode({ cfg: t.cfg, cmds: t.cmds, year: t.head, sub: t.sub }); store.set('ca.last', kept); return kept; }; setInterval(keep, 5000); window.claude?.hot?.snapshot(() => ({ code: keep() }));
  void window.claude?.use('sample').then(s => { sample = s as Sample | null; S.ai = !!s; dirty = true; }).catch(() => {}); void window.claude?.use('downloads').then(s => { downloads = s as typeof downloads; S.canSave = !!s; dirty = true; }).catch(() => {});
}
void cap; void upto; Object.assign(window, { ca: { S, stage, town, go, play, onAct, open, order, arm, enter } });
if (window.claude?.hot?.ready) window.claude.hot.ready(d => void start(d)); else void start(window.claude?.hot?.data);
