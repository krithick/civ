/** Static rules: technologies, governments, laws, goods. No simulation logic. */

export const GOODS = ['Food', 'Timber', 'Metal', 'Fuel', 'Wares', 'Luxuries'] as const;
export const G = { FOOD: 0, TIMBER: 1, METAL: 2, FUEL: 3, WARES: 4, LUX: 5 };
/** Reference value of one unit, measured in one person's food for a year. */
export const VALUE = [1, 0.3, 2.2, 0.5, 2.4, 6];

export const ERAS = ['Foraging', 'Neolithic', 'Bronze', 'Classical', 'Medieval', 'Early modern', 'Industrial', 'Modern', 'Information'] as const;

/** Multipliers a technology can raise. `sail` is a level, everything else compounds. */
export type Mul = 'yield' | 'farm' | 'craft' | 'mine' | 'med' | 'mil' | 'trade' | 'sci' | 'admin' | 'build' | 'energy' | 'sail';
export const MULS: Mul[] = ['yield', 'farm', 'craft', 'mine', 'med', 'mil', 'trade', 'sci', 'admin', 'build', 'energy', 'sail'];

export interface Tech { id: number; key: string; name: string; era: number; cost: number; pre: number[]; fx: Partial<Record<Mul, number>>; need: number[]; tag: 'food' | 'craft' | 'war' | 'sea' | 'state' | 'mind' | 'health' }

const T = (key: string, name: string, era: number, tag: Tech['tag'], pre: string, fx: Tech['fx'], need: number[] = []) => ({ key, name, era, tag, pre, fx, need });
const RAW = [
  T('farming', 'Agriculture', 1, 'food', '', { yield: 24, farm: 0.05 }),
  T('pottery', 'Pottery', 1, 'craft', '', { craft: 0.25, trade: 0.1 }),
  T('herding', 'Animal husbandry', 1, 'food', '', { yield: 0.12, farm: 0.06 }),
  T('weaving', 'Weaving', 1, 'craft', 'herding', { craft: 0.2, trade: 0.05 }),
  T('masonry', 'Masonry', 1, 'state', 'pottery', { build: 0.4, mil: 0.1 }),
  T('irrigation', 'Irrigation', 1, 'food', 'farming', { yield: 0.22 }),
  T('boats', 'Boat building', 1, 'sea', 'pottery', { sail: 1, trade: 0.1 }),
  T('copper', 'Copper working', 2, 'craft', 'pottery', { mine: 0.4, craft: 0.12, mil: 0.15 }, [1]),
  T('wheel', 'The wheel', 2, 'craft', 'herding pottery', { trade: 0.2, farm: 0.05 }),
  T('writing', 'Writing', 2, 'mind', 'farming pottery', { sci: 0.45, admin: 0.4, trade: 0.08 }),
  T('plough', 'The plough', 2, 'food', 'farming herding', { yield: 0.15, farm: 0.12 }),
  T('bronze', 'Bronze', 2, 'war', 'copper', { mil: 0.4, craft: 0.18, build: 0.1 }, [1, 2]),
  T('calendar', 'Astronomy and calendars', 2, 'mind', 'writing', { sci: 0.12, yield: 0.06 }),
  T('law', 'Written law', 2, 'state', 'writing', { admin: 0.35 }),
  T('sailing', 'Sailing', 2, 'sea', 'boats weaving', { sail: 1, trade: 0.25 }),
  T('riding', 'Horse riding', 2, 'war', 'herding', { mil: 0.25, admin: 0.12 }, [8]),
  T('iron', 'Iron working', 3, 'war', 'copper', { mil: 0.45, farm: 0.12, craft: 0.2, mine: 0.4 }, [3]),
  T('coinage', 'Coinage', 3, 'state', 'law wheel', { trade: 0.35, admin: 0.1 }),
  T('maths', 'Mathematics', 3, 'mind', 'calendar', { sci: 0.25, build: 0.15 }),
  T('philosophy', 'Philosophy', 3, 'mind', 'law calendar', { sci: 0.2, admin: 0.1 }),
  T('engineering', 'Roads and aqueducts', 3, 'state', 'maths masonry', { build: 0.45, trade: 0.15, admin: 0.25, med: 0.05 }),
  T('medicine', 'Classical medicine', 3, 'health', 'philosophy', { med: 0.12 }),
  T('watermill', 'Water mills', 4, 'craft', 'engineering', { craft: 0.25, energy: 0.35 }),
  T('rotation', 'Crop rotation', 4, 'food', 'plough iron', { yield: 0.28 }),
  T('collar', 'Heavy plough and collar', 4, 'food', 'iron wheel', { yield: 0.14, farm: 0.18 }),
  T('paper', 'Paper', 4, 'mind', 'writing weaving', { sci: 0.25, admin: 0.2 }),
  T('compass', 'The compass', 4, 'sea', 'sailing maths', { sail: 1, trade: 0.2 }),
  T('guilds', 'Guilds and contracts', 4, 'craft', 'coinage', { craft: 0.25, trade: 0.1 }),
  T('university', 'Universities', 4, 'mind', 'paper philosophy', { sci: 0.4 }),
  T('gunpowder', 'Gunpowder', 4, 'war', 'iron university', { mil: 0.6, mine: 0.1 }),
  T('banking', 'Banking', 4, 'state', 'guilds maths', { trade: 0.3, admin: 0.1 }),
  T('printing', 'Printing', 5, 'mind', 'paper guilds', { sci: 0.5, admin: 0.15 }),
  T('navigation', 'Ocean navigation', 5, 'sea', 'compass gunpowder', { sail: 2, trade: 0.3 }),
  T('method', 'Scientific method', 5, 'mind', 'printing university', { sci: 0.7 }),
  T('agronomy', 'Scientific farming', 5, 'food', 'rotation printing', { yield: 0.55, farm: 0.35 }),
  T('company', 'Joint-stock companies', 5, 'state', 'banking navigation', { trade: 0.35, craft: 0.15 }),
  T('calculus', 'Calculus and mechanics', 5, 'mind', 'method', { sci: 0.25, build: 0.15, mil: 0.15 }),
  T('inoculation', 'Inoculation', 5, 'health', 'method medicine', { med: 0.3 }),
  T('steam', 'Steam power', 6, 'craft', 'calculus iron', { energy: 1.6, mine: 0.8, craft: 0.5 }, [5]),
  T('factory', 'Factories', 6, 'craft', 'steam company', { craft: 1.3 }),
  T('railway', 'Railways', 6, 'state', 'steam', { trade: 0.8, admin: 0.5, mil: 0.25, sail: 1 }),
  T('chemistry', 'Chemistry', 6, 'mind', 'method', { sci: 0.25, yield: 0.5, craft: 0.2 }),
  T('germs', 'Germ theory', 6, 'health', 'chemistry inoculation', { med: 0.7 }),
  T('sanitation', 'Sanitation', 6, 'health', 'germs engineering', { med: 0.45 }),
  T('electric', 'Electricity', 6, 'craft', 'steam chemistry', { energy: 0.9, craft: 0.6, sci: 0.2 }),
  T('suffrage', 'Mass politics', 6, 'state', 'printing factory', { admin: 0.3 }),
  T('engine', 'Combustion engines', 7, 'craft', 'electric factory', { energy: 0.9, trade: 0.4, mil: 0.8, farm: 1.2 }, [6]),
  T('fertiliser', 'Synthetic fertiliser', 7, 'food', 'chemistry electric', { yield: 1.5 }),
  T('tractors', 'Mechanised farming', 7, 'food', 'engine', { farm: 3.2, yield: 0.12 }),
  T('antibiotics', 'Antibiotics', 7, 'health', 'germs', { med: 0.9 }),
  T('radio', 'Broadcasting', 7, 'state', 'electric', { admin: 0.35, sci: 0.1 }),
  T('aviation', 'Aviation', 7, 'war', 'engine', { mil: 0.6, trade: 0.3, sail: 2 }),
  T('planning', 'Family planning', 7, 'health', 'antibiotics suffrage', { med: 0.1 }),
  T('fission', 'Nuclear fission', 7, 'war', 'electric aviation', { mil: 1.2, energy: 0.4 }),
  T('electronics', 'Electronics', 7, 'mind', 'radio', { sci: 0.35, craft: 0.4 }),
  T('computing', 'Computing', 8, 'mind', 'electronics', { sci: 0.7, craft: 0.4, admin: 0.2 }),
  T('genetics', 'Genetics', 8, 'health', 'computing antibiotics', { med: 0.35, yield: 0.5 }),
  T('network', 'Global networks', 8, 'mind', 'computing', { sci: 0.4, trade: 0.5 }),
  T('renewables', 'Renewable energy', 8, 'craft', 'electronics', { energy: 0.6 }),
  T('robotics', 'Automation', 8, 'craft', 'computing', { craft: 0.9, farm: 0.6 }),
  T('fusion', 'Fusion power', 8, 'craft', 'fission network', { energy: 1.5, craft: 0.3 }),
  T('orbit', 'Spaceflight', 8, 'war', 'computing fission', { sci: 0.3, mil: 0.2 }),
];
const at = new Map(RAW.map((t, i) => [t.key, i]));
/** Base research cost by era. Diffusion and institutions decide how fast it is really paid. */
const COST = [0, 22, 110, 420, 1650, 6000, 17000, 40000, 90000];
export const TECHS: Tech[] = RAW.map((t, id) => ({ ...t, id, cost: COST[t.era] * (t.key === 'farming' ? 1.1 : 1), pre: t.pre ? t.pre.split(' ').map(k => at.get(k)!) : [] }));
export const TX = Object.fromEntries(RAW.map((t, i) => [t.key, i])) as Record<string, number>;

export const POWERS = ['Landed elite', 'Clergy', 'Merchants', 'Commoners', 'Military'] as const;

export interface Gov { name: string; ruler: string; like: number[]; tax: number; legit: number; corrupt: number; sci: number; trade: number; mil: number; free: number; reach: number; need?: string; term: number }
/** `like` = how much each power bloc wants this form. `free` = civil liberty, `reach` = distance the centre can govern. */
export const GOVS: Gov[] = [
  { name: 'Band council', ruler: 'Elder', like: [0.1, 0.2, 0.1, 0.9, 0.1], tax: 0.25, legit: 0.7, corrupt: 0.02, sci: 0.9, trade: 0.9, mil: 0.7, free: 0.8, reach: 0.4, term: 0 },
  { name: 'Chiefdom', ruler: 'Chief', like: [0.6, 0.4, 0.2, 0.3, 0.7], tax: 0.5, legit: 0.6, corrupt: 0.08, sci: 0.9, trade: 0.9, mil: 1, free: 0.45, reach: 0.65, term: 0 },
  { name: 'Monarchy', ruler: 'Monarch', like: [0.95, 0.55, 0.25, 0.1, 0.6], tax: 0.8, legit: 0.62, corrupt: 0.14, sci: 1, trade: 0.95, mil: 1.1, free: 0.25, reach: 1, need: 'writing', term: 0 },
  { name: 'Theocracy', ruler: 'High Priest', like: [0.3, 1.2, 0.1, 0.35, 0.15], tax: 0.75, legit: 0.72, corrupt: 0.12, sci: 0.85, trade: 0.9, mil: 0.9, free: 0.15, reach: 0.95, need: 'writing', term: 0 },
  { name: 'Patrician republic', ruler: 'Consul', like: [0.6, 0.15, 1.35, 0.35, 0.2], tax: 0.85, legit: 0.58, corrupt: 0.12, sci: 1.15, trade: 1.2, mil: 1, free: 0.55, reach: 0.85, need: 'law', term: 6 },
  { name: 'Bureaucratic empire', ruler: 'Emperor', like: [0.55, 0.35, 0.35, 0.15, 0.95], tax: 1, legit: 0.56, corrupt: 0.2, sci: 1.05, trade: 1.05, mil: 1.2, free: 0.2, reach: 1.6, need: 'coinage', term: 0 },
  { name: 'Democracy', ruler: 'President', like: [0.15, 0.1, 0.8, 1.25, 0.1], tax: 1.1, legit: 0.74, corrupt: 0.07, sci: 1.3, trade: 1.2, mil: 1, free: 1, reach: 1.3, need: 'printing', term: 5 },
  { name: 'One-party state', ruler: 'Chairman', like: [0.1, 0.05, 0.1, 0.75, 1.1], tax: 1.25, legit: 0.55, corrupt: 0.18, sci: 1.1, trade: 0.8, mil: 1.25, free: 0.05, reach: 1.5, need: 'suffrage', term: 0 },
];

export interface Law { key: string; name: string; opts: string[]; note: string[]; need: (string | null)[]; /** what each bloc wants, 0..2 */ want: number[] }
export const LAWS: Law[] = [
  { key: 'labour', name: 'Labour', opts: ['Communal', 'Bonded', 'Free wage'], note: ['Shared work. Low output, low inequality.', 'More output for landowners, more inequality and unrest.', 'Better craft output, higher wages.'], need: [null, null, 'law'], want: [1, 1, 2, 2, 1] },
  { key: 'faith', name: 'Religion', opts: ['Customary', 'State faith', 'Tolerant'], note: ['No policy.', 'Clergy lend legitimacy. Other faiths grow restless.', 'Many faiths live side by side.'], need: [null, null, 'law'], want: [1, 1, 2, 2, 0] },
  { key: 'trade', name: 'Trade', opts: ['Closed', 'Tariffs', 'Open'], note: ['Almost no foreign trade, so few foreign ideas or diseases.', 'Trade is taxed.', 'More trade, faster diffusion, faster epidemics.'], need: [null, null, null], want: [1, 0, 2, 1, 1] },
  { key: 'school', name: 'Schooling', opts: ['None', 'Scribal schools', 'Public schools'], note: ['Knowledge passes by apprenticeship.', 'A literate few run the state.', 'Costly. Raises literacy, invention and demands for a voice.'], need: [null, 'writing', 'printing'], want: [1, 1, 1, 2, 0] },
  { key: 'army', name: 'Army', opts: ['Militia', 'Levy', 'Professional'], note: ['Cheap and weak.', 'Large but unpopular.', 'Strong, expensive, politically ambitious.'], need: [null, null, 'coinage'], want: [1, 0, 0, 0, 2] },
  { key: 'nature', name: 'Conservation', opts: ['None', 'Managed', 'Strict'], note: ['Clear, mine and burn freely.', 'Slower clearing, soils kept in use longer.', 'Forests recover and emissions fall, at a cost to output.'], need: [null, null, 'method'], want: [0, 1, 0, 1, 0] },
  { key: 'move', name: 'Migration', opts: ['Closed', 'Controlled', 'Open'], note: ['Almost nobody crosses the border.', 'Some movement.', 'People go where life is better.'], need: [null, null, null], want: [0, 1, 2, 1, 1] },
];
export const L = { LABOUR: 0, FAITH: 1, TRADE: 2, SCHOOL: 3, ARMY: 4, NATURE: 5, MOVE: 6 };

export const BUDGET = ['Army', 'Schools', 'Public works', 'Welfare', 'Temples'] as const;
export const CULTURE = [['Peaceable', 'Martial'], ['Insular', 'Outward'], ['Worldly', 'Devout'], ['Individual', 'Communal'], ['Egalitarian', 'Hierarchic'], ['Traditional', 'Inventive']] as const;
export const TRAITS = ['Ambition', 'Prudence', 'Piety', 'Curiosity', 'Greed', 'Charisma'] as const;
