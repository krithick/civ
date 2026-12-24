/** The whole mutable world. Plain data only, so it can be cloned, hashed and sent between threads. */
import type { PlanetConfig } from './planet.ts';
import type { Lang } from './names.ts';
import type { Mul } from './data.ts';
import type { Gov } from './city.ts';
import type { Game } from './game.ts';

export interface WorldConfig extends PlanetConfig {
  name: string;
  /** Founding peoples, 1 - 12. */
  peoples: number;
  /** People in each founding settlement. */
  founders: number;
  /** Speed of discovery, 1 = roughly Earth-like. */
  pace: number;
  /** Willingness to fight, 0 - 2. */
  conflict: number;
  /** Frequency of disasters and epidemics, 0 - 2. */
  hazard: number;
  /** Culture of the first people, optional: six axes, -1..1. */
  culture?: number[];
  /** Name of the first people, optional. */
  people?: string;
  /** Break the continents into islands, 0 - 1. Absent on older worlds. */
  isles?: number;
  /** 'one': all land is a single connected continent. 'earth': the real Earth. Absent on older worlds. */
  land?: 'one' | 'earth';
  /** On the real Earth: begin with today's countries instead of the first civilizations. */
  nations?: true;
  /** Weapons matter: workshops arm soldiers. Absent on older worlds. */
  arms?: true;
  /** Armies are made of kinds: archers and cavalry, tanks and planes. Absent on older worlds. */
  units?: true;
  /** Horses, iron, coal and oil must be owned, bought or taken. Absent on older worlds. */
  supply?: true;
  /** Ages are earned: every people starts alike and each next age must be entered. Absent on older worlds. */
  ages?: true;
  /** A world with rulers: every civilization is led by a person or an AI. */
  play?: { /** year the thrones open */ start: number };
}

export const DEFAULT_CONFIG: WorldConfig = {
  name: 'First world', seed: 1931, size: 32, ocean: 0.68, warmth: 0, wet: 1, relief: 1,
  peoples: 6, founders: 400, pace: 1, conflict: 1, hazard: 1,
};

export interface Settlement {
  id: number; civ: number; cell: number; name: string; born: number; alive: boolean; end: number;
  cells: number[];
  kids: number; adults: number; elders: number;
  /** Shares of adults: farming, extraction, crafts, trade, learning, arms. The rest are elites and officials. */
  farm: number; dig: number; craft: number; trade: number; learn: number; arms: number;
  stock: number[]; price: number[]; made: number[]; used: number[]; net: number[];
  infra: number; school: number; walls: number;
  gdp: number; wage: number; memory: number; gini: number; density: number; fed: number;
  happy: number; unrest: number; plague: number; strain: number; immune: number;
  cult: number[]; faith: number; zeal: number; lang: number;
  routes: number[]; weather: number; dearth: number; coastal: boolean; river: boolean;
  conquered: number; wonders: number; growth: number; look: number; port: number;
}

export interface Ruler { id: number; name: string; born: number; since: number; traits: number[]; house: number; houseName: string; gen: number; num: number }

export interface Civ {
  id: number; name: string; adj: string; hue: number; born: number; alive: boolean; end: number; parent: number;
  capital: number; lang: number; faith: number; cult: number[];
  gov: number; govSince: number; ruler: Ruler; laws: number[]; tax: number; budget: number[];
  treasury: number; debt: number; revenue: number; coin: number;
  legit: number; corrupt: number; elite: number; psi: number; stab: number; weary: number; seat: number[];
  tech: number[]; prog: number[]; focus: number; mul: Record<Mul, number>; era: number; science: number;
  power: number[]; pins: Record<string, number>;
  pop: number; gdp: number; urban: number; cells: number; army: number; towns: number; happy: number; school: number; gini: number; density: number; wage: number;
  houses: Record<string, number>; counts: number[]; golden: number; peak: number;
  /** Among today's countries each ship stands for a convoy this many times as large. */
  fleet?: number; /** how much industry lacks iron, coal and oil, 0 to 1 */ short?: number;
}

export interface Faith { id: number; name: string; born: number; civ: number; parent: number; founder: string; cult: number[]; zeal: number; souls: number; folk: boolean }
export interface Route { id: number; a: number; b: number; cost: number; sea: boolean; path: number[]; flow: number; live: boolean }
export interface Rel { a: number; b: number; met: number; view: number; trade: number; ally: number; war: number; truce: number; score: number; flow: number; border: number; cause: string; wars: number; taken: number; quiet?: number }

export interface State {
  year: number; seed: number;
  /** Mixed into every random draw. Ensembles change it after a fork to ask "was that luck?" */
  luck: number;
  owner: Int16Array; soil: Float32Array; wood: Float32Array; dirt: Float32Array; dep: Uint8Array;
  towns: Settlement[]; civs: Civ[]; faiths: Faith[]; langs: Lang[]; routes: Route[]; rels: Record<string, Rel>;
  co2: number; warm: number; ghg: number; ash: number; sea: number;
  /** Towns under the player's hand. Absent until the first one, so older worlds replay unchanged. */
  gov?: Gov;
  /** Rulers, treaties on the table, armies and fleets. Absent unless the world was made for play. */
  game?: Game;
  blocks: Record<string, number>; nextPerson: number; nextStrain: number;
  world: { pop: number; gdp: number; urban: number; wars: number; wood: number; dirt: number; soil: number; bio: number; techs: number; dead: number };
}

export type EventKind = 'found' | 'fall' | 'people' | 'tech' | 'war' | 'peace' | 'pact' | 'rule' | 'reform' | 'revolt' | 'split' | 'faith' | 'culture' | 'plague' | 'disaster' | 'famine' | 'economy' | 'climate' | 'architect' | 'city';
export interface HistoryEvent {
  id: string; y: number; k: EventKind;
  /** 1 local colour, 2 regional, 3 a civilization, 4 several, 5 the world */
  w: number;
  c: number[]; s: number; txt: string;
  /** Measured causes, straight from the model. */
  why: [string, string][];
  /** Decision key. Present when What If can undo it. */
  key?: string; data?: Record<string, number | string>;
}

/** Everything the player can do. A world is exactly (config, commands). */
export type Command = { y: number } & (
  | { t: 'pin'; civ: number; field: string; value: number; years: number }   // field: tax, gov, law.N, budget.N, focus
  | { t: 'tech'; civ: number; tech: number; on: boolean }
  | { t: 'deposit'; cell: number; dep: number }
  | { t: 'disaster'; kind: 'quake' | 'flood' | 'drought' | 'volcano' | 'plague'; town: number }
  | { t: 'settle'; cell: number; pop: number; name?: string; culture?: number[] }
  | { t: 'relation'; a: number; b: number; to: 'war' | 'peace' | 'ally' }
  | { t: 'ruler'; civ: number; act: 'die' | 'saint' | 'tyrant' }
  | { t: 'gift'; civ: number; amount: number }
  | { t: 'block'; key: string; years: number }
  | { t: 'luck'; salt: number }
  /** An order inside a governed town, given at tick k of year y. See order() in city.ts */
  | { t: 'city'; k: number; town: number; a: (number | string)[]; p?: string; n?: number }
  /** A ruler's order, given at tick k of year y by player p, whose nth order it is. See obey() in game.ts */
  | { t: 'rule'; k: number; civ: number; a: (number | string)[]; p: string; n: number }
  /** Found a colony of an existing civilization. */
  | { t: 'colony'; civ: number; cell: number; name?: string }
);
