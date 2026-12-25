/** The simulation core: owns the state, orders the yearly step, applies commands. */
import { clamp, cos, hash, log as ln, pow, sin, sqrt, unit } from './dmath.ts';
import { B, D, Heap, buildPlanet, DEPOSITS } from './planet.ts';
import type { Planet } from './planet.ts';
import { GOVS, L, LAWS, TECHS, TX, VALUE } from './data.ts';
import type { Mul } from './data.ts';
import { demonym, makeLang, placeName } from './names.ts';
import type { Civ, Command, EventKind, HistoryEvent, Rel, Settlement, State, WorldConfig } from './state.ts';
import * as nat from './nations.ts';
import * as eco from './economy.ts';
import * as soc from './society.ts';
import * as dip from './diplomacy.ts';
import * as cty from './city.ts';
import type { City } from './city.ts';
import { TICKS } from './citydata.ts';
import * as gm from './game.ts';
import type { Tale } from './game.ts';

export const ENGINE_VERSION = 1;
const pct = (x: number) => `${Math.round(x * 100)}%`;

export class Sim {
  cfg: WorldConfig; planet: Planet; st: State; out: HistoryEvent[] = [];
  /** Refused orders, for the page to explain. Not part of the state. */
  /** rounds of battle that a person's soldiers fought, until someone reads them. Not part of the world */ tales: Tale[] = [];
  replies: { p: string; n: number; why: string }[] = [];
  // Derived caches, rebuilt from state whenever it changes hands. Never part of a save.
  private byCiv: Settlement[][] = []; private alive: Settlement[] = []; private relOf: Rel[][] = []; private pair: (Rel | undefined)[][] = []; private key = 0;
  private dcost: Float64Array; private dfrom: Int32Array; private mark: Int32Array; private stamp = 0; private evn = 0;

  constructor(cfg: WorldConfig, planet?: Planet, state?: State) {
    this.cfg = cfg; this.planet = planet ?? buildPlanet(cfg); if (state?.gov) this.evn = 500; // keep event ids apart when resuming mid-year
    const n = this.planet.n; this.dcost = new Float64Array(n); this.dfrom = new Int32Array(n); this.mark = new Int32Array(n);
    this.st = state ?? this.blank();
    this.rekey(); this.dirty(); this.indexRels();
    if (!state) this.found();
  }

  // ------------------------------------------------------------- randomness
  private rekey() { this.key = hash(this.cfg.seed, this.st.luck, 0x5eed); }
  /** Uniform draw keyed by year, stream and entity: independent of call order. */
  u(stream: number, a = 0, b = 0) { return unit(this.key, this.st.year, stream, a, b); }
  h(stream: number, a = 0, b = 0) { return hash(this.key, this.st.year, stream, a, b); }
  gauss(stream: number, a = 0) { const r = sqrt(-2 * ln(1 - this.u(stream, a, 901))); return r * cos(6.283185307 * this.u(stream, a, 902)); }
  pick<T>(stream: number, a: number, xs: T[]): T { return xs[this.h(stream, a) % xs.length]; }

  // --------------------------------------------------------------- lookups
  live() { return this.alive; }
  townsOf(c: number): Settlement[] { return this.byCiv[c] ?? []; }
  dirty() {
    this.alive = this.st.towns.filter(t => t.alive); this.byCiv = this.st.civs.map(() => []);
    for (const t of this.alive) this.byCiv[t.civ].push(t);
  }
  gov(c: Civ) { return GOVS[c.gov]; }
  capName(c: Civ) { return this.st.towns[c.capital].name; }
  private rk(a: number, b: number) { return a < b ? `${a}:${b}` : `${b}:${a}`; }
  peek(a: number, b: number): Rel | undefined { return this.pair[a]?.[b]; }
  rel(a: number, b: number): Rel {
    const old = this.pair[a]?.[b]; if (old) return old;
    const r: Rel = (this.st.rels[this.rk(a, b)] ??= { a: Math.min(a, b), b: Math.max(a, b), met: 0, view: 0, trade: 0, ally: 0, war: 0, truce: 0, score: 0, flow: 0, border: 0, cause: '', wars: 0, taken: 0 });
    (this.pair[a] ??= [])[b] = r; (this.pair[b] ??= [])[a] = r; return r;
  }
  private indexRels() {
    this.relOf = this.st.civs.map(() => []); this.pair = this.st.civs.map(() => []);
    for (const k in this.st.rels) { const r = this.st.rels[k]; this.relOf[r.a].push(r); this.relOf[r.b].push(r); this.pair[r.a][r.b] = r; this.pair[r.b][r.a] = r; }
  }
  drop(r: Rel) { delete this.st.rels[this.rk(r.a, r.b)]; this.pair[r.a][r.b] = undefined; this.pair[r.b][r.a] = undefined; }
  rels(c: number): Rel[] { return this.relOf[c] ?? []; }
  wars(c: number) { let n = 0; for (const r of this.rels(c)) if (r.war) n++; return n; }
  atWar(c: number) { for (const r of this.rels(c)) if (r.war) return true; return false; }
  dist(i: number, j: number) { const p = this.planet.pos, dx = p[i * 3] - p[j * 3], dy = p[i * 3 + 1] - p[j * 3 + 1], dz = p[i * 3 + 2] - p[j * 3 + 2]; return sqrt(dx * dx + dy * dy + dz * dz); }
  blocked(k: string) { return (this.st.blocks[k] ?? 0) >= this.st.year; }
  pinned(c: Civ, f: string) { return (c.pins[f] ?? 0) >= this.st.year; }
  num(x: number) { return x >= 1e9 ? `${(x / 1e9).toFixed(2)} billion` : x >= 1e6 ? `${(x / 1e6).toFixed(1)} million` : x >= 1e4 ? `${Math.round(x / 1e3)},000` : `${Math.round(x)}`; }
  schoolTarget(c: Civ) { return clamp([0.008, 0.045, 0.32][c.laws[L.SCHOOL]] + c.seat[1] * [0.4, 2.2, 16][c.laws[L.SCHOOL]] + (c.tech[TX.printing] ? 0.05 : 0) + (c.tech[TX.radio] ? 0.05 : 0), 0, 0.97); }
  log(k: EventKind, w: number, c: number[], s: number, txt: string, why: [string, string][], key?: string, data?: Record<string, number | string>) {
    this.out.push({ id: `${this.st.year}.${this.evn++}`, y: this.st.year, k, w, c, s, txt, why, ...(key ? { key } : {}), ...(data ? { data } : {}) });
  }

  // --------------------------------------------------------------- creation
  private blank(): State {
    const p = this.planet;
    return {
      year: 0, seed: this.cfg.seed, luck: 0, owner: new Int16Array(p.n).fill(-1), soil: new Float32Array(p.n).fill(1), wood: Float32Array.from(p.wood), dirt: new Float32Array(p.n), dep: Uint8Array.from(p.dep),
      towns: [], civs: [], faiths: [], langs: [], routes: [], rels: {}, co2: 280, warm: 0, ghg: 0, ash: 0, sea: 0, blocks: {}, nextPerson: 0, nextStrain: 0,
      world: { pop: 0, gdp: 0, urban: 0, wars: 0, wood: 1, dirt: 0, soil: 1, bio: 1, techs: 0, dead: 0 },
    };
  }
  childLang(parent: number) { const l = makeLang(this.cfg.seed, this.st.langs.length, this.st.langs[parent]); this.st.langs.push(l); return l.id; }

  /** Value of a cell as a home, looking one ring out. */
  site(i: number): number {
    const p = this.planet; if (!p.land[i] || p.biome[i] === B.ICE) return -1;
    let s = p.fert[i] * 1.6 + (p.river[i] > 0 ? 0.5 : 0) + (p.coast[i] ? 0.22 : 0) - p.elev[i] * 0.4;
    for (let q = 0; q < 6; q++) { const j = p.nbr[i * 6 + q]; if (j >= 0 && p.land[j]) s += p.fert[j] * 0.45 + (this.st.dep[j] ? 0.08 : 0); }
    return s;
  }
  private found() {
    if (this.cfg.land === 'earth') { if (this.cfg.nations) nat.nations(this); else nat.cradles(this); if (this.cfg.play) gm.begin(this); this.evn = 0; this.census(); return; }
    const p = this.planet, n = clamp(Math.round(this.cfg.peoples), 1, 12), at: number[] = [], sc = new Float64Array(p.n);
    for (let i = 0; i < p.n; i++) sc[i] = this.site(i) * (0.85 + 0.3 * unit(this.cfg.seed, 88, i));
    for (let k = 0; k < n; k++) {
      let b = -1, bs = -1e9;
      for (let i = 0; i < p.n; i++) {
        if (sc[i] < 1.1) continue; let near = 9; for (const j of at) near = Math.min(near, this.dist(i, j));
        const v = sc[i] + (at.length ? 3.2 * Math.min(0.55, near) : 0) - (near < 0.18 ? 9 : 0); if (v > bs) { bs = v; b = i; }
      }
      if (b < 0) break; at.push(b); this.settle(b, this.cfg.founders * (0.85 + 0.3 * unit(this.cfg.seed, 89, k)), k === 0 ? this.cfg.people : undefined, k === 0 ? this.cfg.culture : undefined);
    }
    if (this.cfg.play) { if ((this.cfg.isles ?? 0) > 0.25) for (const c of this.st.civs) { for (const k of ['pottery', 'boats']) c.tech[TX[k]] = 1; soc.retech(c); } gm.begin(this); }
    this.evn = 0; this.census();
  }

  /** A new people appears on empty land. */
  settle(cell: number, pop: number, name?: string, cult?: number[]): Civ | null {
    const st = this.st; if (!this.planet.land[cell] || st.owner[cell] >= 0) return null;
    const lang = makeLang(this.cfg.seed, st.langs.length); st.langs.push(lang);
    const id = st.civs.length, cu = [0, 1, 2, 3, 4, 5].map(k => clamp(cult?.[k] ?? 1.5 * (unit(this.cfg.seed, 90, id, k) - 0.5), -1, 1));
    const f = st.faiths.length; st.faiths.push({ id: f, name: `${lang.name} rites`, born: st.year, civ: id, parent: -1, founder: '', cult: [...cu], zeal: 0.25, souls: pop, folk: true });
    const c = this.newCiv({ name: name || placeName(lang, 5000 + id), capital: st.towns.length, lang: lang.id, cult: cu, parent: -1 }); c.faith = f;
    const t = this.newTown(cell, c, pop, placeName(lang, 6000 + id)); c.capital = t.id;
    this.dirty(); soc.crown(this, c, true, true); soc.aggregate(this, c, [t]);
    this.log('people', 3, [c.id], t.id, `${Math.round(pop)} people settle at ${t.name}${t.river ? ' beside a river' : t.coastal ? ' on the coast' : ''}. They call themselves ${c.adj}.`, [['Land quality', this.site(cell).toFixed(1)], ['Language', lang.name]]);
    return c;
  }

  newCiv(o: { name: string; capital: number; lang: number; cult: number[]; parent: number }): Civ {
    const st = this.st, id = st.civs.length, busy = new Set(st.civs.filter(c => c.alive).map(c => c.hue)); let hue = id % 24;
    for (let k = 0; k < 24 && busy.has(hue); k++) hue = (hue + 1) % 24;
    const used = new Set(st.civs.map(c => c.name)); let name = o.name; if (used.has(name)) { const l = st.langs[o.lang]; for (let k = 0; k < 40 && used.has(name); k++) name = placeName(l, 7000 + id * 41 + k); }
    const c: Civ = {
      id, name, adj: demonym(name), hue, born: st.year, alive: true, end: 0, parent: o.parent, capital: o.capital, lang: o.lang, faith: 0, cult: o.cult, gov: 0, govSince: st.year,
      ruler: { id: -1, name: '', born: 0, since: 0, traits: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], house: -1, houseName: '', gen: 0, num: 1 }, laws: [0, 0, 1, 0, 0, 0, 1], tax: 0.08, budget: [0.3, 0.05, 0.3, 0.1, 0.25],
      treasury: 0, debt: 0, revenue: 0, coin: 1, legit: 0.65, corrupt: 0.03, elite: 0.008, psi: 0.3, stab: 0.8, weary: 0, seat: [0, 0, 0, 0, 0], tech: TECHS.map(() => 0), prog: TECHS.map(() => 0), focus: -1,
      mul: {} as Record<Mul, number>, era: 0, science: 0, power: [0.2, 0.2, 0.1, 0.4, 0.1], pins: {}, pop: 0, gdp: 0, urban: 0, cells: 0, army: 0, towns: 1, happy: 55, school: 0, gini: 0.25, density: 0.1, wage: 1.4, houses: {}, counts: [], golden: 0, peak: 0, ...(this.cfg.nations ? { fleet: 20 } : {}),
    };
    soc.retech(c); st.civs.push(c); if (st.game) st.game.seats[id] = gm.seat(); this.byCiv.push([]); this.relOf.push([]); return c;
  }

  newTown(cell: number, c: Civ, pop: number, name: string): Settlement {
    const st = this.st, p = this.planet, id = st.towns.length, used = st.towns.some(t => t.alive && t.name === name);
    const from = st.towns[c.capital];
    if (this.cfg.land === 'earth' && !this.cfg.nations || this.cfg.nations && st.year > 0) name = nat.cityName(this, cell) ?? name;
    const t: Settlement = {
      id, civ: c.id, cell, name: used ? `New ${name}` : name, born: st.year, alive: true, end: 0, cells: [cell], kids: pop * 0.37, adults: pop * 0.57, elders: pop * 0.06,
      farm: 0.75, dig: 0.06, craft: 0.1, trade: 0.03, learn: 0, arms: 0.004, stock: [pop * 0.6, 0, 0, 0, 0, 0], price: [...VALUE], made: [0, 0, 0, 0, 0, 0], used: [0, 0, 0, 0, 0, 0], net: [0, 0, 0, 0, 0, 0],
      infra: 0, school: 0, walls: 0, gdp: 0, wage: 1.4, memory: 1.4, gini: 0.24, density: 0.1, fed: 1, happy: 58, unrest: 0, plague: 0, strain: 0, immune: from?.immune ?? 0.1, cult: [...(from?.cult ?? c.cult)], faith: c.faith, zeal: 0.5, lang: c.lang,
      routes: [], weather: 1, dearth: 0, coastal: p.coast[cell] > 0, river: p.river[cell] > 0, conquered: 0, wonders: 0, growth: 0.01, look: hash(this.cfg.seed, 95, id) % 1000, port: 0,
    };
    st.towns.push(t); st.owner[cell] = id;
    for (let q = 0; q < 6; q++) { const j = p.nbr[cell * 6 + q]; if (j >= 0 && p.land[j] && st.owner[j] < 0 && p.fert[j] > 0.2 && t.cells.length < 4) { t.cells.push(j); st.owner[j] = id; } }
    this.link(t, c); return t;
  }

  // ----------------------------------------------------------- movement cost
  private cost(i: number, sail: number): number {
    const p = this.planet, k = 32 / this.cfg.size;
    if (!p.land[i]) { if (p.biome[i] === B.ICE) return 1e9; const deep = p.biome[i] === B.DEEP; return k * (sail < 1 ? 1e9 : deep ? (sail >= 4 ? 0.22 : sail >= 3 ? 0.55 : sail >= 2 ? 1.1 : 1e9) : sail >= 3 ? 0.3 : 0.5); }
    const b = p.biome[i]; return k * (1 + p.elev[i] * 4 + (b === B.DESERT ? 0.9 : b === B.RAIN ? 0.7 : b === B.ICE ? 4 : b === B.TUNDRA ? 0.8 : 0) - (p.river[i] > 0 ? 0.35 : 0));
  }
  /** Cheapest-path search from a cell. `visit` returns true to stop. */
  private search(from: number, max: number, sail: number, road: number, visit: (i: number, c: number) => boolean, pass?: (i: number) => boolean) {
    const H = new Heap(), p = this.planet, s = ++this.stamp; this.dcost[from] = 0; this.dfrom[from] = -1; this.mark[from] = s; H.push(0, from);
    while (H.size) {
      const i = H.pop(), c = H.last; if (c > this.dcost[i]) continue; if (visit(i, c)) return;
      for (let q = 0; q < 6; q++) {
        const j = p.nbr[i * 6 + q]; if (j < 0 || (pass && !pass(j))) continue;
        const n = c + this.cost(j, sail) / (p.land[j] ? road : 1) + (p.land[i] !== p.land[j] ? 0.7 : 0); if (n > max) continue;
        if (this.mark[j] !== s || n < this.dcost[j]) { this.mark[j] = s; this.dcost[j] = n; this.dfrom[j] = i; H.push(n, j); }
      }
    }
  }
  /** Width of a cell on the unit globe. */
  /** What a cell of good land feeds. Today's countries need more from it than the model's own long history does. */
  get feeds() { return eco.CELL_FEEDS * (this.cfg.nations ? 4 : 1); }
  get cell() { return (0.0425 * 32) / this.cfg.size; }
  toll(i: number, sail: number) { return (this.cost(i, sail) * this.cfg.size) / 32; }
  /** Way for a force: 0 over land, 1 by water between ports, 2 either. */
  way(from: number, to: number, how: number, c: Civ): { path: number[]; cost: number } | null {
    const p = this.planet, road = sqrt(1 + 0.25 * (c.mul.trade - 1)), sail = how ? Math.max(1, c.mul.sail) : 0; let out: { path: number[]; cost: number } | null = null;
    this.search(from, 70, sail, road, (i, cost) => { if (i !== to) return false; const path: number[] = []; for (let j = i; j >= 0; j = this.dfrom[j]) path.push(j); out = { path: path.reverse(), cost }; return true; }, how === 1 ? i => !p.land[i] || i === to || i === from : undefined); return out;
  }
  /** Settlers from one town found another. */
  plant(c: Civ, from: Settlement, cell: number, name?: string) { const m = clamp(700 / eco.popOf(from), 0, 0.25), pop = eco.popOf(from) * m, t = this.newTown(cell, c, pop, name || placeName(this.st.langs[c.lang], hash(this.cfg.seed, cell, 3))); t.faith = from.faith; t.cult = [...from.cult]; from.kids *= 1 - m; from.adults *= 1 - m; from.elders *= 1 - m; this.link(t, c, 2); this.dirty(); this.log('found', 2, [c.id], t.id, `${c.name} plants a colony at ${t.name}.`, [['Settlers', this.num(pop)], ['Sent from', from.name]]); return t; }
  /** Open routes from a settlement to its nearest neighbours. */
  link(t: Settlement, c: Civ, extra = 0) {
    const st = this.st, sail = c.mul.sail, road = sqrt(1 + 0.25 * (c.mul.trade - 1)), max = 9 + sail * 1.6 + (c.era >= 6 ? 5 : 0); let left = 4 + extra; const have = new Set(t.routes.filter(r => st.routes[r].live).map(r => (st.routes[r].a === t.id ? st.routes[r].b : st.routes[r].a)));
    if (have.size > 8) return;
    this.search(t.cell, max, sail, road, (i, cost) => {
      const o = st.owner[i]; if (o < 0 || o === t.id || st.towns[o].cell !== i || have.has(o)) return false;
      const b = st.towns[o]; if (b.routes.filter(r => st.routes[r].live).length > 9) return false;
      const path: number[] = []; let sea = false; for (let j = i; j >= 0; j = this.dfrom[j]) { path.push(j); if (!this.planet.land[j]) sea = true; }
      const r = { id: st.routes.length, a: t.id, b: o, cost, sea, path: path.reverse(), flow: 0, live: true };
      st.routes.push(r); t.routes.push(r.id); b.routes.push(r.id); have.add(o); return --left <= 0;
    });
    t.port = sail;
  }

  // --------------------------------------------------------------- the year
  step(cmds: Command[] = []) {
    const st = this.st; if (st.gov) this.closeCities(); st.year++; this.evn = 0; this.indexRels();
    for (const c of cmds) if (!st.game || c.t === 'block' || c.t === 'luck') this.apply(c); // rulers act through orders, not miracles
    eco.globalClimate(this);
    for (const s of this.alive) eco.produce(this, s, st.civs[s.civ]);
    eco.trade(this);
    for (const s of this.alive) eco.live(this, s, st.civs[s.civ]);
    eco.epidemics(this);
    for (const s of this.alive) { const c = st.civs[s.civ]; soc.mood(this, s, c); soc.culture(this, s, c); }
    soc.prophets(this);
    for (const c of st.civs) {
      if (!c.alive) continue; const ts = this.townsOf(c.id); if (!ts.length) { this.vanish(c); continue; }
      if (!st.towns[c.capital].alive || st.towns[c.capital].civ !== c.id) c.capital = ts.reduce((a, b) => (eco.popOf(b) > eco.popOf(a) ? b : a)).id;
      soc.aggregate(this, c, ts); c.weary = clamp(c.weary - (this.atWar(c.id) ? 0 : 0.045));
      soc.treasury(this, c); soc.blocs(this, c); soc.science(this, c); soc.policy(this, c); soc.politics(this, c); soc.secession(this, c); soc.works(this, c);
    }
    this.spread(); this.migrate(); dip.diplomacy(this); if (st.game) gm.yearly(this); this.hazards(); this.fade(); eco.ecology(this); this.census();
  }

  // --------------------------------------------------------------- cities
  cityOf(town: number): City | undefined { return this.st.gov?.cities.find(c => c.town === town); }
  /** Bonuses a governed city gives its region: food, crafts, trade, schooling, health, mood, research. */
  give(town: number, k: number): number { return this.st.gov ? this.cityOf(town)?.give[k] ?? 0 : 0; }
  /** Run the rest of this year's city ticks, then take the yearly step. */
  next(due: Map<number, Command[]>) {
    const y = this.st.year, l = due.get(y)?.filter(c => c.t === 'city' || c.t === 'rule'); if (this.st.gov || l?.length) for (let k = this.st.gov?.sub ?? 0; k < TICKS; k++) this.cityTick(l);
    this.step(due.get(y + 1)?.filter(c => c.t !== 'city' && c.t !== 'rule'));
  }
  /** Carry out city orders due at the current tick that have not been carried out yet. */
  cityOrders(l: Command[] | undefined) {
    if (!l?.length) return; const k = this.st.gov?.sub ?? 0, now = l.filter(c => (c.t === 'city' || c.t === 'rule') && c.k === k); for (let q = this.st.gov?.done ?? 0; q < now.length; q++) { const c = now[q]; if (c.t === 'rule') { if (this.st.game) { this.st.gov!.done = q + 1; const why = Array.isArray(c.a) ? gm.obey(this, String(c.p), c.civ, c.a) : 'That order is not understood.'; if (why) this.replies.push({ p: c.p, n: c.n, why }); } continue; } if (c.t !== 'city') continue; const t = this.st.towns[c.town]; const g = (this.st.gov ??= { sub: 0, done: 0, cities: [], lanes: [] }); g.done = q + 1; if (!t?.alive || !Array.isArray(c.a)) continue; if (this.st.game) { const s = this.st.game.seats[t.civ]; if (!s?.p || s.p !== c.p) { this.replies.push({ p: c.p ?? '', n: c.n ?? 0, why: 'You do not rule this town.' }); continue; } s.last = this.st.year; }
      const city = this.cityOf(c.town);
      if (c.a[0] === 'charter') { if (!city && g.cities.length < (this.st.game ? 24 : 8)) { const n = cty.charter(this, t, c.a[1] !== 0); g.cities.push(n); this.log('city', 3, [t.civ], t.id, `You take charge of ${t.name}.`, [['Region', `${this.num(eco.popOf(t))} people`], ['Civilization', this.st.civs[t.civ].name]]); } }
      else if (c.a[0] === 'lane') { const [, to, good, n] = c.a.map(Number); if (city && this.cityOf(to) && to !== c.town && good >= 0 && good < cty.MAKES && Number.isFinite(n)) { g.lanes = g.lanes.filter(x => !(x.a === c.town && x.b === to && x.g === good)); if (n > 0) g.lanes.push({ a: c.town, b: to, g: good, n: clamp(n, 0, 600) }); } }
      else if (city) cty.order(this, city, c.a);
    }
  }
  cityTick(l?: Command[]) { this.cityOrders(l); const g = this.st.gov; if (!g) return; for (const c of g.cities) cty.tick(this, c); if (g.lanes.length) cty.lanes(this, g); if (this.st.game) gm.tick(this); g.sub++; g.done = 0; }
  private closeCities() { const g = this.st.gov!; while (g.sub < TICKS) this.cityTick(); g.cities = g.cities.filter(c => this.st.towns[c.town].alive); for (const c of g.cities) cty.yearEnd(this, c); g.lanes = g.lanes.filter(l => this.cityOf(l.a) && this.cityOf(l.b)); g.sub = 0; g.done = 0; }

  private vanish(c: Civ) { c.alive = false; c.end = this.st.year; this.log('fall', c.peak > 1e6 ? 5 : 3, [c.id], c.capital, `The last homes of ${c.name} stand empty.`, [['Greatest population', this.num(c.peak)]]); }

  /** Claim more land when crowded; send out colonists when there is somewhere better to go. */
  private spread() {
    const st = this.st, p = this.planet, ring = 0.0425 * 32 / this.cfg.size;
    for (const s of [...this.alive]) {
      const c = st.civs[s.civ], pop = eco.popOf(s);
      if (s.density > 0.42 && s.cells.length < 24 && this.u(90, s.id) < 0.3 + 0.4 * s.density) {
        let b = -1, bs = 0.04; const max = ring * (c.era >= 4 ? 3.3 : 2.5);
        for (const i of s.cells) for (let q = 0; q < 6; q++) {
          const j = p.nbr[i * 6 + q]; if (j < 0 || !p.land[j] || st.owner[j] >= 0 || p.biome[j] === B.ICE) continue; const d = this.dist(j, s.cell); if (d > max) continue;
          const v = p.fert[j] + (st.dep[j] ? 0.2 : 0) + (c.era >= 6 ? 0.06 : 0) - d * 1.2 + 0.1; if (v > bs) { bs = v; b = j; }
        }
        if (b >= 0) { s.cells.push(b); st.owner[b] = s.id; }
      }
      if (c.mul.sail > s.port && s.coastal && this.u(91, s.id) < 0.1) this.link(s, c, 2);
      else if ((st.year + s.id) % 60 === 0) this.link(s, c, 1);
      const go = (pop > 900 ? 0.012 : 0) * clamp((s.density - 0.3) * 2.2, 0.2, 1.4) * (0.8 + 0.5 * c.cult[1] + 0.3 * c.ruler.traits[0]);
      if (this.u(92, s.id) < go && !this.blocked(`found:${s.id}`)) this.colonise(s, c, pop);
    }
  }
  private colonise(s: Settlement, c: Civ, pop: number) {
    const st = this.st, sail = c.mul.sail, max = 6.5 + 1.8 * Math.max(0, sail - 1) + (c.era >= 5 ? 5 : 0), ring = 0.0425 * 32 / this.cfg.size; let best = -1, bs = 0.95 - (c.era >= 4 ? 0.3 : 0) - (c.era >= 6 ? 0.25 : 0);
    this.search(s.cell, max, sail, 1, (i, cost) => {
      if (!this.planet.land[i] || st.owner[i] >= 0) return false; const v = this.site(i) - cost * 0.05 + 0.25 * this.u(93, i); if (v <= bs) return false;
      for (const t of this.alive) if (this.dist(t.cell, i) < ring * 2.9) return false;
      bs = v; best = i; return false;
    });
    if (best < 0) return;
    const m = clamp(pop * 0.07, 150, 9000) / pop; if (m > 0.4) return;
    const t = this.newTown(best, c, pop * m, placeName(st.langs[c.lang], hash(this.cfg.seed, best, 3)));
    t.cult = s.cult.map((v, k) => clamp(v + (this.u(94, t.id, k) - 0.5) * 0.22, -1, 1)); t.faith = s.faith; t.immune = s.immune; t.kids = s.kids * m; t.adults = s.adults * m; t.elders = s.elders * m * 0.4;
    s.kids *= 1 - m; s.adults *= 1 - m; s.elders *= 1 - m * 0.4; this.dirty();
    this.log('found', c.towns < 4 ? 2 : 1, [c.id], t.id, `Colonists from ${s.name} found ${t.name}${t.river ? ' on a river' : t.coastal ? ' by the sea' : ''}.`, [['Crowding at home', `${pct(s.density)} of capacity`], ['Site quality', bs.toFixed(1)], ['Settlers', this.num(pop * m)]], `found:${s.id}`);
  }
  private migrate() {
    const st = this.st, pull = (s: Settlement) => s.happy / 100 + 0.35 * ln(s.wage + 1) - 0.5 * s.density - 2 * (1 - s.fed) - s.plague;
    for (const r of st.routes) {
      if (!r.live) continue; const a = st.towns[r.a], b = st.towns[r.b]; if (!a.alive || !b.alive) continue; const ca = st.civs[a.civ], cb = st.civs[b.civ];
      const d = pull(b) - pull(a), [f, t, cf, ct] = d > 0 ? [a, b, ca, cb] : [b, a, cb, ca]; let open = 1; if (cf !== ct) open = this.rel(cf.id, ct.id).war ? 0 : [0.04, 0.35, 1][ct.laws[L.MOVE]] * [0.5, 1, 1][cf.laws[L.MOVE]];
      const m = clamp(0.006 * Math.min(1.2, Math.abs(d)) * open / (1 + r.cost * 0.08), 0, 0.01), n = f.adults * m; if (n < 0.5) continue;
      const k = f.kids * m * 0.7, w = (n + k) / (eco.popOf(t) + n + k); f.adults -= n; f.kids -= k; t.adults += n; t.kids += k; for (let q = 0; q < 6; q++) t.cult[q] += (f.cult[q] - t.cult[q]) * w;
    }
  }

  private hazards() {
    const st = this.st, z = this.cfg.hazard, p = this.planet; if (!this.alive.length) return;
    if (this.u(100) < 0.006 * z) { st.ash = clamp(0.35 + this.u(101) * 0.9, 0, 1.2); this.log('climate', st.ash > 0.8 ? 4 : 2, [], -1, `A great eruption dims the sun. Harvests fail for ${st.ash > 0.8 ? 'years' : 'a season'}.`, [['Cooling', `${(st.ash * 2.2).toFixed(1)} °C`]]); }
    for (const s of this.alive) {
      const r = this.u(102, s.id), big = eco.popOf(s) > 2e5;
      if (r < 0.0011 * z * p.stress[s.cell]) this.strike('quake', s, 0.3 + 0.7 * this.u(103, s.id), big);
      else if (r > 1 - 0.0007 * z * (s.river && s.weather > 1.05 ? 2.4 : s.coastal ? 0.5 + st.ghg * 0.4 : 0)) this.strike('flood', s, 0.2 + 0.6 * this.u(103, s.id), big);
    }
    if (st.ghg > 1.2 && this.u(104) < 0.02) this.log('climate', 3, [], -1, `The world is ${st.warm.toFixed(1)} °C warmer than it was. Hot regions lose harvests, cold ones gain.`, [['Carbon dioxide', `${Math.round(st.co2)} ppm`], ['Sea level', `+${(st.sea * 100).toFixed(0)} cm`]]);
  }
  strike(kind: 'quake' | 'flood', s: Settlement, f: number, big: boolean) {
    const own = this.cityOf(s.id); if (own) cty.smite(this, own, kind, f);
    const c = this.st.civs[s.civ], safe = clamp(1 - 0.05 * s.infra - 0.1 * (c.era - 3), 0.15, 1), d = 0.09 * f * f * safe, pop = eco.popOf(s);
    s.kids *= 1 - d; s.adults *= 1 - d; s.elders *= 1 - d; s.infra *= 1 - 0.55 * f; s.stock[0] *= 1 - 0.6 * f;
    if (pop > 3000) this.log('disaster', big && f > 0.6 ? 3 : 2, [c.id], s.id, kind === 'quake' ? `An earthquake levels much of ${s.name}.` : `Floodwater drowns the fields of ${s.name}.`, [['Dead', this.num(pop * d)], [kind === 'quake' ? 'Fault activity' : 'Rains', kind === 'quake' ? pct(this.planet.stress[s.cell]) : `${pct(s.weather)} of normal`]]);
  }
  /** Settlements too small to go on are abandoned. */
  private fade() {
    let any = false; for (const s of this.alive) if (eco.popOf(s) < 45) { any = true; s.alive = false; s.end = this.st.year; for (const i of s.cells) this.st.owner[i] = -1; for (const r of s.routes) this.st.routes[r].live = false; this.st.world.dead++; this.log('fall', 1, [s.civ], s.id, `${s.name} is abandoned.`, [['People left', String(Math.round(eco.popOf(s)))]]); }
    if (any) this.dirty();
  }
  private census() {
    const st = this.st, w = st.world; w.pop = 0; w.gdp = 0; w.urban = 0; w.wars = 0; for (const f of st.faiths) f.souls = 0;
    for (const s of this.alive) { const p = eco.popOf(s); w.pop += p; w.gdp += s.gdp; w.urban += p * (1 - s.farm); st.faiths[s.faith].souls += p; } w.urban /= Math.max(1, w.pop);
    for (const k in st.rels) if (st.rels[k].war) w.wars++;
    if (st.year % 50 === 0 && st.year) this.compact();
  }
  /** Drop dead routes so long histories do not slow down. */
  private compact() {
    const st = this.st, map = new Map<number, number>(), keep = st.routes.filter(r => r.live && st.towns[r.a].alive && st.towns[r.b].alive); keep.forEach((r, i) => { map.set(r.id, i); r.id = i; }); st.routes = keep;
    for (const t of st.towns) t.routes = t.alive ? t.routes.filter(r => map.has(r)).map(r => map.get(r)!) : [];
    for (const k in st.blocks) if (st.blocks[k] < st.year) delete st.blocks[k];
  }

  // -------------------------------------------------------------- commands
  apply(c: Command) {
    const st = this.st, say = (civs: number[], s: number, txt: string) => this.log('architect', 3, civs, s, txt, [['Cause', 'your intervention']]);
    const civ = 'civ' in c ? st.civs[c.civ] : undefined; if ('civ' in c && !civ?.alive) return;
    switch (c.t) {
      case 'pin': {
        const [f, k] = c.field.split('.'), i = Number(k), until = c.years > 0 ? st.year + c.years : -1; civ!.pins[c.field] = until;
        if (c.years <= 0) { say([civ!.id], civ!.capital, `${civ!.name} may again decide its own ${f === 'law' ? LAWS[i].name.toLowerCase() + ' law' : f === 'gov' ? 'form of government' : f === 'tax' ? 'taxes' : 'budget'}.`); return; }
        if (f === 'tax') { civ!.tax = clamp(c.value, 0, 0.6); say([civ!.id], civ!.capital, `You set the tax rate of ${civ!.name} to ${pct(civ!.tax)}.`); }
        else if (f === 'gov' && GOVS[c.value]) { civ!.gov = c.value; civ!.govSince = st.year; soc.crown(this, civ!, true, true); say([civ!.id], civ!.capital, `You make ${civ!.name} a ${GOVS[c.value].name.toLowerCase()}. ${civ!.ruler.name} takes power.`); }
        else if (f === 'law' && LAWS[i]?.opts[c.value]) { civ!.laws[i] = c.value; say([civ!.id], civ!.capital, `You set ${LAWS[i].name.toLowerCase()} law in ${civ!.name} to ${LAWS[i].opts[c.value].toLowerCase()}.`); }
        else if (f === 'budget' && i >= 0 && i < 5) civ!.budget[i] = clamp(c.value);
        return;
      }
      case 'tech': if (c.on) { if (!civ!.tech[c.tech]) { civ!.tech[c.tech] = 1; if (civ!.focus === c.tech) civ!.focus = -1; soc.retech(civ!); say([civ!.id], civ!.capital, `You teach ${TECHS[c.tech].name.toLowerCase()} to ${civ!.name}.`); } } else { civ!.tech[c.tech] = 0; civ!.prog[c.tech] = 0; st.blocks[`tech:${c.civ}:${c.tech}`] = st.year + 150; soc.retech(civ!); say([civ!.id], civ!.capital, `${civ!.name} forgets ${TECHS[c.tech].name.toLowerCase()}.`); } return;
      case 'deposit': if (this.planet.land[c.cell]) { st.dep[c.cell] = c.dep; const o = st.owner[c.cell]; say(o >= 0 ? [st.towns[o].civ] : [], o, `You place ${DEPOSITS[c.dep].toLowerCase()} ${o >= 0 ? `near ${st.towns[o].name}` : 'in the wilds'}.`); } return;
      case 'disaster': {
        const s = st.towns[c.town]; if (!s?.alive) return; if (c.kind === 'plague') eco.outbreak(this, s, 0.8); else if (c.kind === 'volcano') { st.ash = 1.1; say([], s.id, `You wake a volcano near ${s.name}. Ash dims the sun over the whole world.`); this.strike('quake', s, 0.9, true); }
        else if (c.kind === 'drought') { s.stock[0] = 0; s.fed = 0.6; for (const i of s.cells) st.soil[i] *= 0.6; say([s.civ], s.id, `You bring drought to ${s.name}. Its soils blow away.`); } else this.strike(c.kind, s, 1, true); return;
      }
      case 'settle': { const n = this.settle(c.cell, c.pop, c.name, c.culture); if (n) { const top = Math.max(...st.civs.filter(o => o.alive && o !== n).map(o => o.era), 0); if (top > 2) { for (const t of TECHS) if (t.era <= 1) n.tech[t.id] = 1; soc.retech(n); } } return; }
      case 'relation': {
        const a = st.civs[c.a], b = st.civs[c.b]; if (!a?.alive || !b?.alive || a === b) return; const r = this.rel(a.id, b.id); if (!r.met) r.met = st.year;
        if (c.to === 'war' && !r.war) dip.declare(this, r, a, b, dip.might(this, a) / (dip.might(this, a) + dip.might(this, b) + 1), true); else if (c.to === 'peace' && r.war) { dip.peace(this, r); r.view = 0; r.truce = st.year + 60; } else if (c.to === 'ally') { if (r.war) dip.peace(this, r); r.ally = st.year; r.view = 70; r.truce = st.year + 60; say([a.id, b.id], a.capital, `You bind ${a.name} and ${b.name} in alliance.`); } return;
      }
      case 'ruler': { const old = civ!.ruler.name; soc.crown(this, civ!, c.act !== 'die', true); if (c.act === 'saint') civ!.ruler.traits = [0.35, 0.9, 0.5, 0.9, 0.05, 0.95]; if (c.act === 'tyrant') civ!.ruler.traits = [0.98, 0.1, 0.3, 0.2, 0.95, 0.15]; say([civ!.id], civ!.capital, c.act === 'die' ? `${old} dies suddenly. ${civ!.ruler.name} rules ${civ!.name}.` : `${civ!.ruler.name}, ${c.act === 'saint' ? 'wise and beloved' : 'cruel and ambitious'}, takes power in ${civ!.name}.`); return; }
      case 'gift': civ!.treasury += civ!.gdp * c.amount; civ!.debt = 0; say([civ!.id], civ!.capital, `You fill the treasury of ${civ!.name}.`); return;
      case 'colony': {
        const p = this.planet; if (!p.land[c.cell] || st.owner[c.cell] >= 0) return; const from = st.towns[civ!.capital], m = clamp(700 / eco.popOf(from), 0, 0.25), pop = eco.popOf(from) * m; if (pop < 60) return;
        const t = this.newTown(c.cell, civ!, pop, c.name || placeName(st.langs[civ!.lang], hash(this.cfg.seed, c.cell, 3))); t.faith = from.faith; from.kids *= 1 - m; from.adults *= 1 - m; from.elders *= 1 - m; this.link(t, civ!, 2); this.dirty(); say([civ!.id], t.id, `You send ${this.num(pop)} settlers from ${from.name} to found ${t.name}.`); return;
      }
      case 'city': case 'rule': return;
      case 'block': st.blocks[c.key] = st.year + c.years; return;
      case 'luck': st.luck = c.salt; this.rekey(); return;
    }
  }

  /** 32-bit fingerprint of the full state. Equal fingerprints mean equal histories. */
  fingerprint(): string {
    let a = 2166136261, b = 0x9e3779b9; const f = new Float64Array(1), u = new Uint32Array(f.buffer);
    const put = (x: number) => { f[0] = x; a = Math.imul(a ^ u[0], 16777619) ^ u[1]; b = Math.imul((b ^ a) + (a >>> 13), 0x85ebca6b) | 0; };
    const walk = (v: unknown): void => { if (typeof v === 'number') put(v); else if (typeof v === 'boolean') put(v ? 1 : 0); else if (typeof v === 'string') { put(v.length); for (let i = 0; i < v.length; i++) put(v.charCodeAt(i)); } else if (ArrayBuffer.isView(v)) { const t = v as unknown as ArrayLike<number>; for (let i = 0; i < t.length; i++) put(t[i]); } else if (Array.isArray(v)) { put(v.length); v.forEach(walk); } else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) { walk(k); walk((v as Record<string, unknown>)[k]); } };
    walk(this.st); return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
  }
}
export { D, pow, sin };
