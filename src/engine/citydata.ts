/** Rule tables for the city layer: goods, citizen classes, buildings, goals. No simulation logic. */
import { TX } from './data.ts';

/** City ticks in one world year. */
export const TICKS = 36;
/** City map is N x N tiles. */
export const N = 64;

export interface Good { key: string; name: string; /** world market it is priced on */ world: number; /** coins per crate */ price: number; color: string }
const g = (key: string, name: string, world: number, price: number, color: string): Good => ({ key, name, world, price, color });
export const CITY_GOODS: Good[] = [
  g('wood', 'Logs', 1, 3, '#9b6b43'), g('planks', 'Planks', 1, 7, '#d6a064'), g('stone', 'Stone', 1, 9, '#b9b2ae'), g('fish', 'Fish', 0, 5, '#6fb9d6'), g('grain', 'Grain', 0, 4, '#e6c04f'), g('flour', 'Flour', 0, 7, '#f1e6cd'), g('bread', 'Bread', 0, 11, '#cf8a45'),
  g('wool', 'Wool', 4, 6, '#efe6dc'), g('cloth', 'Cloth', 4, 16, '#d0608f'), g('ore', 'Ore', 2, 9, '#a0705d'), g('coal', 'Coal', 3, 7, '#6a5f66'), g('tools', 'Tools', 4, 32, '#8fb0c4'), g('beer', 'Beer', 0, 11, '#e0972f'), g('spices', 'Spices', 5, 24, '#e2553d'),
  g('books', 'Books', 4, 30, '#8d6fd1'), g('gold', 'Gold ore', 5, 30, '#ffc54d'), g('jewels', 'Jewellery', 5, 95, '#f08fc0'), g('steel', 'Steel', 2, 30, '#8a97a8'), g('machines', 'Machines', 4, 62, '#5f9a9a'), g('oil', 'Oil', 3, 16, '#3f3640'), g('electronics', 'Electronics', 4, 110, '#48c7a5'),
];
export const GI = Object.fromEntries(CITY_GOODS.map((x, i) => [x.key, i])) as Record<string, number>;

export const SERVICES = [
  ['well', 'Water'], ['market', 'Market'], ['temple', 'Temple'], ['tavern', 'Tavern'], ['school', 'School'], ['guard', 'Fire watch'], ['bath', 'Baths'], ['doctor', 'Doctor'], ['theatre', 'Theatre'], ['hospital', 'Hospital'], ['water', 'Running water'], ['university', 'University'], ['media', 'Broadcasts'], ['power', 'Electricity'],
] as const;
export const SI = Object.fromEntries(SERVICES.map((x, i) => [x[0], i])) as Record<string, number>;

export interface Tier { name: string; one: string; homes: number; tax: number; /** goods eaten per person per tick */ eat: Record<string, number>; need: string[]; tech: string[]; cost: Record<string, number>; /** land value needed to move up into this class */ land: number }
export const TIERS: Tier[] = [
  { name: 'Settlers', one: 'settler', homes: 10, tax: 0.032, eat: { fish: 0.004 }, need: ['well', 'market'], tech: [], cost: {}, land: 0 },
  { name: 'Commoners', one: 'commoner', homes: 16, tax: 0.05, eat: { fish: 0.003, bread: 0.0025, cloth: 0.0015 }, need: ['well', 'market', 'temple'], tech: ['farming', 'pottery'], cost: { planks: 2 }, land: 0 },
  { name: 'Artisans', one: 'artisan', homes: 26, tax: 0.075, eat: { fish: 0.0025, bread: 0.003, cloth: 0.002, beer: 0.002, tools: 0.0008 }, need: ['well', 'market', 'temple', 'tavern', 'school'], tech: ['law', 'masonry'], cost: { planks: 3, stone: 3 }, land: 0.3 },
  { name: 'Burghers', one: 'burgher', homes: 40, tax: 0.115, eat: { fish: 0.002, bread: 0.003, cloth: 0.0022, beer: 0.002, tools: 0.0008, books: 0.0012, spices: 0.001 }, need: ['market', 'temple', 'tavern', 'school', 'guard', 'bath', 'doctor'], tech: ['coinage', 'engineering'], cost: { stone: 5, tools: 1 }, land: 0.42 },
  { name: 'Engineers', one: 'engineer', homes: 80, tax: 0.15, eat: { fish: 0.0015, bread: 0.003, cloth: 0.0022, beer: 0.0022, tools: 0.0006, books: 0.0012, machines: 0.0008 }, need: ['market', 'tavern', 'school', 'guard', 'doctor', 'theatre', 'hospital', 'water', 'power'], tech: ['factory', 'electric'], cost: { stone: 4, steel: 4 }, land: 0.42 },
  { name: 'Citizens', one: 'citizen', homes: 160, tax: 0.21, eat: { fish: 0.001, bread: 0.0025, cloth: 0.002, beer: 0.002, books: 0.001, machines: 0.0009, spices: 0.0008, jewels: 0.0003, electronics: 0.0007 }, need: ['market', 'guard', 'theatre', 'hospital', 'water', 'power', 'university', 'media'], tech: ['electronics', 'antibiotics'], cost: { steel: 8, machines: 2 }, land: 0.5 },
];
/** Share of residents who work. */
export const WORKING = 0.5;

export type Cat = 'homes' | 'food' | 'materials' | 'crafts' | 'services' | 'industry' | 'trade' | 'parks';
export const CATS: [Cat, string][] = [['homes', 'Homes'], ['food', 'Food'], ['materials', 'Materials'], ['crafts', 'Crafts'], ['services', 'Services'], ['industry', 'Industry'], ['trade', 'Trade'], ['parks', 'Parks']];
export interface Bt {
  id: number; key: string; name: string; cat: Cat; size: number; coin: number; mats: Record<string, number>; upkeep: number; work: [number, number] | null; use: Record<string, number>; make: Record<string, number>; tech: string;
  /** ground it needs: water beside it, hill under it, trees around it, a vein of one of `veins` under it */
  site?: 'water' | 'hill' | 'trees' | 'vein' | 'soil'; veins?: number[]; service?: string; cap?: number; radius?: number; smoke?: number; beauty?: number; needs?: number; gives?: number; store?: number; haul?: number; build: number; note: string; /** weapons made at full output */ arms?: number; /** the kind of army it builds instead of plain weapons */ unit?: number;
}
type Extra = Partial<Pick<Bt, 'site' | 'veins' | 'service' | 'cap' | 'radius' | 'smoke' | 'beauty' | 'needs' | 'gives' | 'store' | 'haul' | 'build' | 'arms' | 'unit'>>;
const RAW: Omit<Bt, 'id'>[] = [];
const b = (key: string, name: string, cat: Cat, size: number, coin: number, mats: Bt['mats'], upkeep: number, work: Bt['work'], use: Bt['use'], make: Bt['make'], tech: string, note: string, x: Extra = {}) => RAW.push({ key, name, cat, size, coin, mats, upkeep, work, use, make, tech, note, build: 2, ...x });
b('hall', 'Town hall', 'trade', 3, 0, {}, 0, null, {}, {}, '', 'Stores goods. Every road must lead back to it.', { store: 80 });
b('house', 'House', 'homes', 2, 5, { planks: 2 }, 0, null, {}, {}, '', 'People move in, pay taxes and work. Houses grow by themselves when every need is met.', { build: 1 });
b('fishery', 'Fishery', 'food', 2, 60, { planks: 4 }, 0.5, [0, 12], {}, { fish: 1 }, '', 'Place beside water.', { site: 'water' });
b('farm', 'Grain farm', 'food', 4, 80, { planks: 4 }, 0.5, [0, 16], {}, { grain: 1.2 }, 'farming', 'Yields follow the region’s soil and this year’s weather.', { site: 'soil' });
b('mill', 'Mill', 'food', 2, 120, { planks: 6 }, 0.7, [1, 8], { grain: 2 }, { flour: 2 }, 'farming', 'Two farms keep one mill busy.');
b('bakery', 'Bakery', 'food', 2, 100, { planks: 5 }, 0.7, [1, 10], { flour: 2 }, { bread: 2 }, 'pottery', 'One mill feeds one bakery.');
b('brewery', 'Brewery', 'food', 3, 160, { planks: 6, stone: 2 }, 1, [1, 12], { grain: 1.5 }, { beer: 1.5 }, 'pottery', 'Competes with the mill for grain.');
b('spice', 'Spice garden', 'food', 4, 200, { planks: 6 }, 1, [1, 16], {}, { spices: 1 }, 'farming', 'Needs spices or salt in the region. Otherwise import them.', { site: 'vein', veins: [7, 9] });
b('lumber', 'Woodcutter', 'materials', 2, 40, {}, 0.3, [0, 8], {}, { wood: 1 }, '', 'Works the trees around it. Building over the forest slows it down.', { site: 'trees' });
b('saw', 'Sawmill', 'materials', 2, 60, {}, 0.4, [0, 8], { wood: 1 }, { planks: 1 }, '', 'Planks build almost everything early on.');
b('quarry', 'Quarry', 'materials', 3, 120, { planks: 8 }, 0.8, [0, 20], {}, { stone: 1 }, 'masonry', 'Must reach into a hillside.', { site: 'hill', smoke: 0.6 });
b('charcoal', 'Charcoal burner', 'materials', 2, 80, { planks: 4 }, 0.5, [0, 8], { wood: 2 }, { coal: 1 }, 'pottery', 'Fuel for a region without coal.', { smoke: 0.8 });
b('mine', 'Ore mine', 'materials', 3, 200, { planks: 10, stone: 2 }, 1.2, [1, 20], {}, { ore: 1.2 }, 'copper', 'Needs a vein of copper, tin or iron.', { site: 'vein', veins: [1, 2, 3], smoke: 0.9 });
b('coalmine', 'Coal mine', 'materials', 3, 250, { planks: 8, stone: 6 }, 1.4, [1, 24], {}, { coal: 2.6 }, 'iron', 'Needs a coal seam.', { site: 'vein', veins: [5], smoke: 1.2 });
b('goldmine', 'Gold mine', 'materials', 3, 300, { planks: 10, stone: 6 }, 1.6, [1, 20], {}, { gold: 0.6 }, 'copper', 'Needs a vein of gold.', { site: 'vein', veins: [4], smoke: 0.8 });
b('oilwell', 'Oil well', 'materials', 2, 700, { steel: 6 }, 2.4, [4, 12], {}, { oil: 1.4 }, 'engine', 'Needs an oil field.', { site: 'vein', veins: [6], smoke: 1.8 });
b('sheep', 'Sheep farm', 'crafts', 4, 80, { planks: 4 }, 0.5, [0, 10], {}, { wool: 1 }, 'herding', 'Wool for the weavers.');
b('weaver', 'Weaver', 'crafts', 2, 120, { planks: 6 }, 0.8, [1, 12], { wool: 1 }, { cloth: 1 }, 'weaving', 'One sheep farm keeps one weaver busy.');
b('smithy', 'Smithy', 'crafts', 2, 180, { planks: 6, stone: 4 }, 1.2, [2, 10], { ore: 1, coal: 0.6 }, { tools: 1 }, 'copper', 'Tools for artisans and for finer buildings.', { smoke: 1 });
b('script', 'Print house', 'crafts', 2, 260, { planks: 6, stone: 6 }, 1.6, [2, 10], { wood: 1 }, { books: 1 }, 'writing', 'Scribes at first, presses once printing is known.');
b('jeweller', 'Jeweller', 'crafts', 2, 320, { stone: 8, tools: 2 }, 2, [3, 8], { gold: 0.5, coal: 0.3 }, { jewels: 0.5 }, 'coinage', 'Sells well abroad long before your own people want it.');
b('well', 'Well', 'services', 1, 20, {}, 0.1, null, {}, {}, '', 'Clean water for the streets nearby.', { service: 'well', cap: 320, radius: 11, build: 1 });
b('market', 'Market square', 'services', 3, 100, { planks: 6 }, 0.8, [0, 6], {}, {}, '', 'Where people collect their food and goods.', { service: 'market', cap: 1100, radius: 20 });
b('temple', 'Temple', 'services', 3, 200, { planks: 10 }, 1, [1, 6], {}, {}, 'farming', 'Commoners expect one within reach.', { service: 'temple', cap: 1500, radius: 22, beauty: 1.2 });
b('tavern', 'Tavern', 'services', 2, 150, { planks: 8 }, 1, [1, 6], {}, {}, 'pottery', 'Where artisans drink their beer.', { service: 'tavern', cap: 1100, radius: 18 });
b('school', 'School', 'services', 3, 320, { planks: 10, stone: 8 }, 1.8, [1, 8], {}, {}, 'writing', 'Raises literacy across the region.', { service: 'school', cap: 1600, radius: 24 });
b('guard', 'Fire watch', 'services', 2, 180, { planks: 6 }, 1.2, [1, 8], {}, {}, 'pottery', 'Puts out fires before they spread.', { service: 'guard', cap: 4000, radius: 24 });
b('doctor', 'Doctor', 'services', 2, 300, { planks: 6, stone: 6 }, 1.6, [2, 6], {}, {}, 'medicine', 'Fewer deaths when plague arrives.', { service: 'doctor', cap: 2200, radius: 22 });
b('bath', 'Baths', 'services', 3, 420, { stone: 16 }, 2, [1, 10], {}, {}, 'engineering', 'Burghers will not live without them.', { service: 'bath', cap: 2400, radius: 24, beauty: 1 });
b('theatre', 'Theatre', 'services', 4, 900, { planks: 10, stone: 24 }, 3.5, [2, 14], {}, {}, 'philosophy', 'Reaches most of a town.', { service: 'theatre', cap: 7000, radius: 34, beauty: 1.6 });
b('university', 'University', 'services', 4, 1600, { stone: 30, tools: 6 }, 5, [3, 20], {}, {}, 'university', 'Speeds up your civilization’s research.', { service: 'university', cap: 14000, radius: 40, beauty: 1.6 });
b('hospital', 'Hospital', 'services', 4, 1800, { stone: 16, steel: 12 }, 6, [3, 24], {}, {}, 'germs', 'Modern medicine for a whole district.', { service: 'hospital', cap: 12000, radius: 38 });
b('water', 'Waterworks', 'services', 3, 1000, { stone: 10, steel: 8 }, 3, [2, 10], {}, {}, 'sanitation', 'Piped water replaces wells for engineers and citizens.', { service: 'water', cap: 14000, radius: 42 });
b('media', 'Broadcast hall', 'services', 3, 1800, { stone: 10, steel: 12 }, 6, [4, 16], {}, {}, 'radio', 'News and music for citizens.', { service: 'media', cap: 14000, radius: 42, needs: 8 });
b('steelworks', 'Steelworks', 'industry', 4, 900, { stone: 20, tools: 6 }, 5, [2, 40], { ore: 2, coal: 2 }, { steel: 2 }, 'steam', 'Keep it away from homes. Smoke lowers land value.', { smoke: 3.2, build: 6 });
b('factory', 'Factory', 'industry', 4, 1500, { stone: 12, steel: 14, tools: 6 }, 7, [3, 40], { steel: 1, coal: 0.5 }, { machines: 1.5 }, 'factory', 'Makes machines for homes and industry.', { smoke: 2.8, build: 6 });
b('powerplant', 'Power station', 'industry', 4, 1200, { stone: 16, steel: 12 }, 6, [2, 20], { coal: 1.6 }, {}, 'electric', 'Burns coal. Current follows the roads.', { gives: 120, smoke: 3.6, build: 6 });
b('wind', 'Wind turbines', 'industry', 2, 1300, { steel: 10 }, 3, null, {}, {}, 'renewables', 'Clean power, no fuel.', { gives: 40, build: 4 });
b('electronics', 'Electronics works', 'industry', 4, 2600, { steel: 20, machines: 8 }, 12, [4, 50], { machines: 0.5, oil: 0.5 }, { electronics: 1.2 }, 'electronics', 'The last step up for your citizens.', { smoke: 1, needs: 20, build: 8 });
b('depot', 'Warehouse', 'trade', 3, 150, { planks: 8 }, 0.6, null, {}, {}, '', 'More storage, and shorter trips for the workshops around it.', { store: 60 });
b('caravan', 'Caravan yard', 'trade', 3, 200, { planks: 8 }, 1, [0, 10], {}, {}, 'herding', 'Buys and sells over land routes.', { haul: 1.6 });
b('harbour', 'Harbour', 'trade', 3, 260, { planks: 14 }, 1.2, [0, 14], {}, {}, 'boats', 'Buys and sells by sea or river. Carries twice what caravans can.', { haul: 3.2, site: 'water' });
b('garden', 'Garden', 'parks', 1, 20, {}, 0.05, null, {}, {}, '', 'Lifts land value on a few tiles around it.', { beauty: 0.9, radius: 5, build: 1 });
b('park', 'Park', 'parks', 3, 160, { planks: 2 }, 0.4, null, {}, {}, 'farming', 'Homes around it can grow into finer ones.', { beauty: 2.6, radius: 9 });
b('statue', 'Statue', 'parks', 1, 150, { stone: 4 }, 0.1, null, {}, {}, 'masonry', 'Small, dear and admired.', { beauty: 2, radius: 7 });
b('monument', 'Monument', 'parks', 5, 4000, { planks: 30, stone: 80, tools: 12 }, 3, null, {}, {}, 'masonry', 'Takes two years to raise. The whole region remembers it.', { beauty: 7, radius: 20, build: 72 });
// Added later. They stand at the end so that the numbers of all other buildings stay as they were in older worlds.
b('armourer', 'Weaponsmith', 'crafts', 2, 220, { planks: 6, stone: 4 }, 1.4, [2, 12], { ore: 0.8, coal: 0.5, planks: 0.4 }, {}, 'copper', 'Spears, swords and shields for your armies.', { smoke: 1, arms: 1 });
b('foundry', 'Gun foundry', 'crafts', 3, 700, { stone: 14, tools: 6 }, 3, [2, 26], { ore: 1.6, coal: 1.4, tools: 0.3 }, {}, 'gunpowder', 'Casts cannon and muskets. Far more than a smith can make by hand.', { smoke: 2, build: 4, arms: 2.4 });
b('armsworks', 'Arms factory', 'industry', 4, 2200, { stone: 14, steel: 18, tools: 8 }, 9, [3, 48], { steel: 1.4, machines: 0.5, coal: 0.6 }, {}, 'engine', 'Rifles, shells and vehicles by the trainload.', { smoke: 2.8, build: 6, arms: 6 });
b('bowyer', 'Bowyer', 'crafts', 2, 130, { planks: 5 }, 0.9, [1, 9], { planks: 0.6, wool: 0.3 }, {}, '', 'Bows and the archers to draw them.', { arms: 1, unit: 0 });
b('stables', 'Cavalry stables', 'crafts', 3, 280, { planks: 10 }, 1.7, [1, 14], { grain: 1.4, tools: 0.12 }, {}, 'riding', 'Trains riders and their horses.', { arms: 1.1, unit: 1 });
b('siegeyard', 'Siege workshop', 'crafts', 3, 340, { planks: 10, stone: 6 }, 2, [2, 16], { planks: 1.2, tools: 0.3 }, {}, 'engineering', 'Rams, towers and stone throwers for walled towns.', { arms: 0.9, unit: 2 });
b('gunworks', 'Cannon works', 'crafts', 3, 820, { stone: 14, tools: 6 }, 3.2, [2, 28], { ore: 1.6, coal: 1.4, tools: 0.3 }, {}, 'gunpowder', 'Artillery that breaks lines and walls.', { smoke: 2, build: 4, arms: 1.6, unit: 3 });
b('tankworks', 'Tank factory', 'industry', 4, 2600, { stone: 14, steel: 22, tools: 8 }, 11, [3, 52], { steel: 1.8, machines: 0.8, oil: 0.4 }, {}, 'engine', 'Tanks. They need steel, machines and oil.', { smoke: 2.6, build: 7, arms: 2.2, unit: 4 });
b('airworks', 'Aircraft works', 'industry', 4, 3200, { stone: 12, steel: 22, machines: 8 }, 13, [4, 48], { steel: 0.6, machines: 1, oil: 0.6 }, {}, 'aviation', 'Warplanes, with a strip to fly them from.', { smoke: 1.2, needs: 18, build: 8, arms: 2.2, unit: 5 });
b('flakworks', 'Air defence works', 'industry', 3, 2000, { steel: 16, machines: 4 }, 8, [3, 34], { steel: 1, machines: 0.5 }, {}, 'aviation', 'Guns and radar that clear the sky.', { smoke: 1.4, build: 6, arms: 2, unit: 6 });
b('missileworks', 'Missile plant', 'industry', 4, 3600, { steel: 24, machines: 10 }, 14, [4, 50], { steel: 0.6, electronics: 0.5, oil: 0.5 }, {}, 'electronics', 'Each missile flies once, and far.', { smoke: 1, needs: 24, build: 9, arms: 1.8, unit: 7 });
b('navalyard', 'Naval yard', 'industry', 4, 2400, { planks: 10, stone: 14, steel: 16 }, 9, [2, 46], { steel: 1.6, coal: 1, tools: 0.3 }, {}, 'steam', 'Warships. Build it beside water.', { site: 'water', smoke: 2, build: 7, arms: 2, unit: 8 });
/** One unit of weapons arms this share of the region around a town. Towns stand for far more people than they show. */
export const ARMED = 0.00024;
export const BT: Bt[] = RAW.map((x, id) => ({ ...x, id }));
export const BI = Object.fromEntries(BT.map(x => [x.key, x.id])) as Record<string, number>;
for (const x of BT) if (x.tech && TX[x.tech] === undefined) throw new Error(`unknown technology ${x.tech}`);
/** Who makes each good. */
export const MAKER: number[] = CITY_GOODS.map(q => BT.findIndex(x => x.make[q.key]));

/** Why a building is not at full output. Index is stored on the building. */
export const STATUS = ['Working', 'Under construction', 'Not connected to the town hall by road', 'Not enough workers', 'Waiting for goods', 'Storage is full', 'Nothing left to work here', 'No electricity', 'Closed by you', 'On fire', 'No trade routes reach this town'] as const;
export const ST = { OK: 0, BUILD: 1, ROAD: 2, HANDS: 3, INPUT: 4, FULL: 5, SITE: 6, POWER: 7, OFF: 8, FIRE: 9, ROUTE: 10 };

export interface Goal { text: string; hint: string; give: Record<string, number> }
export const GOALS: Goal[] = [
  { text: 'House 60 people', hint: 'Draw a road from the town hall, then drag homes along it.', give: { coin: 150, planks: 10 } },
  { text: 'Feed them: 1 crate of fish a tick', hint: 'Put a fishery on the shore and join it to the road.', give: { coin: 120 } },
  { text: 'Make your own planks', hint: 'A woodcutter in the forest and a sawmill by the road.', give: { coin: 150, planks: 15 } },
  { text: 'Give every home a well and a market', hint: 'Open Map views on the right to see who is left out.', give: { coin: 250 } },
  { text: 'Welcome 100 commoners', hint: 'Settlers with fish, water and a market become commoners once farming and pottery are known.', give: { coin: 300, planks: 20 } },
  { text: 'Bake bread', hint: 'Farms, then a mill, then a bakery.', give: { coin: 300 } },
  { text: 'Weave cloth', hint: 'A sheep farm and a weaver.', give: { coin: 300, stone: 10 } },
  { text: 'Earn 200 coins from trade', hint: 'Build a caravan yard or harbour, then set a good to sell.', give: { coin: 400 } },
  { text: 'Welcome 150 artisans', hint: 'They ask for bread, cloth and a temple first. Your civilization also needs written law.', give: { coin: 600, stone: 25 } },
  { text: 'Forge tools', hint: 'Ore and coal meet in a smithy.', give: { coin: 600, tools: 8 } },
  { text: 'House 3,000 people', hint: 'Check land value: smoke keeps homes poor.', give: { coin: 1200 } },
  { text: 'Welcome 300 burghers', hint: 'Baths, a doctor and a fire watch come first.', give: { coin: 1500, tools: 10 } },
  { text: 'Raise a monument', hint: 'Save 80 stone and 4,000 coins.', give: { coin: 2000 } },
  { text: 'Pour steel', hint: 'Steam power opens the steelworks.', give: { coin: 2500, steel: 20 } },
  { text: 'Light the streets for 500 engineers', hint: 'A power station, waterworks and a hospital.', give: { coin: 4000, machines: 6 } },
  { text: 'Become home to 2,000 citizens', hint: 'Electronics, a university and a broadcast hall.', give: { coin: 10000 } },
];
