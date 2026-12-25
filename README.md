# Civilization Architect

A living world of civilizations, with a city builder inside it. Peoples settle a generated planet, then farm, trade, invent, fight, split and fall for thousands of years.

Play on an invented world, or on **the real Earth**: more than 160 of today's countries inside their borders with their own cities, or the first civilizations where they really arose.

There are three ways in:

- **Rule a civilization.** Lead one people. Every other realm has a ruler too, an AI that trades, allies, blackmails and conquers under the same rules as you.
- **Share a world.** Other people take thrones beside you in the same running world. AIs lead the rest.
- **Watch as architect.** Stand above it all: rewind, intervene, or branch history and compare two timelines side by side.

In each of them you can step into a town and build it tile by tile. The town stands in the same world: its roads lead to real neighbours, and you can keep zooming out until the streets become the globe.

## Run it

```bash
npm install && npm run build && npm run serve
```

| Command | What it does |
|---|---|
| `npm test` | Engine tests: determinism, replay, forks, save codes, 3000-year invariants |
| `npm run e2e` | Browser tests through the real controls (needs Playwright and a build) |
| `npm run lab -- run --seed 7 --years 3000 --events` | One history in the terminal |
| `node src/lab/soak.ts 8 3000` | Eight seeds in parallel, one line of outcomes each |
| `node src/lab/rulers.ts 7 2000 0.8 --events` | AI rulers alone: seed, years, how broken up the land is |
| `node src/lab/city.ts 1931 200 60 0 0 --map --why` | A steward plays a town: seed, start year, years, plan (1 as it stands, 0 bare ground), size rank |

## How it fits together

```
src/engine/   pure simulation, no DOM, no clock, no Math.random
  planet      geodesic grid, plates, winds and rain, rivers, biomes, deposits. New worlds are one connected continent
  earth       the real Earth on the grid: land, heights, climate, rivers, straits, ores, borders, cities
  nations     founds today's countries, or the first civilizations, on that Earth
  economy     climate, farming, extraction, crafts, prices, trade, births and deaths, disease, soil and forest
  society     happiness, power blocs, stress, government, rulers, laws, science, culture, faith
  diplomacy   contact, opinion, treaties, war, conquest, union
  sim         owns the state, orders the yearly step, applies commands
  citydata    goods, citizen classes, buildings, goals
  city        the tile city: ground, streets, production, homes, trade, fire, links to the world
  game        thrones, treaties, armies, fleets, sieges: every order a ruler may give, and whether it is allowed
  ages        what each age takes, and entering it
  supply      horses, iron, coal and oil: fields, needs, the market between treaty partners, fuel and shortage
  units       kinds of army: what each is worth, what it beats, how it is built, joined and lost
  rulers      the AI on a throne: five temperaments, answers to letters, war plans
  steward     rule-based planner: lays out standing towns, builds while you are away, plays the balance tests
  timeline    snapshots, rewind, fork, luck ensembles, save codes
src/ui/       worker host, Three.js globe, Histomap timeline, the screens
  country     the land around a governed town, drawn from the planet and the state of the world
  net         shared worlds: who is here, what time it is, whose order came when
src/lab/      headless runs
```

**A world is (config, commands).** Everything else is derived, so a save is a few hundred characters, growing with each order you give in a town, and replays exactly.

**Determinism holds across browsers.** `Math.exp` and friends may differ in the last digit between engines, so `dmath.ts` builds them from basic arithmetic. The same 2600-year histories were run on V8 and JavaScriptCore and gave identical fingerprints.

**Randomness is addressed, not consumed.** Each draw is a hash of (seed, year, stream, entity). Changing one decision does not shift anyone else's dice, so a what-if differs because of the change.

**The language model reads, it never writes.** It receives a JSON extract of the record and returns prose. Nothing it says enters the state.

## The city layer

A governed town adds `state.gov` to the world. It runs 36 ticks inside each world year, so rewind, what-if and save codes cover it with no extra machinery. Worlds without a governed town never gain that key and replay bit for bit as they did before the layer existed (a test pins the fingerprint).

| From the world to the town | From the town to its region |
|---|---|
| Technology unlocks buildings, classes and productivity | Craft output, food and trade bonuses |
| Mineral deposits of the region appear as veins on the map | Literacy, health and mood |
| Soil and this year's weather set farm yields | Research, through a university |
| Routes, tariffs, war and regional prices rule trade | Buildings and walls |
| Plague, quake, flood and conquest reach the streets | A share of taxes for the treasury |

- **Chains.** 21 goods and 58 kinds of building, for example farm, mill, bakery, or ore and coal to steel to machines to electronics.
- **Classes.** Settlers, commoners, artisans, burghers, engineers, citizens. Each eats more goods, needs more services and supplies its own kind of worker, so you cannot upgrade everyone.
- **Streets.** Everything must connect to the town hall. Services reach along streets, carts lose time to distance and jams, smoke lowers land value, fire spreads.
- **No edge.** The street map is one cell of the planet. `src/ui/country.ts` draws the cells around it from the same data: coast, rivers, hills, how much forest is left, borders, neighbouring towns at their true bearing, caravans on the real roads, ships on the real lanes, armies where they really stand. A test checks that the land outside starts exactly where the streets end. Beyond the first cell distances are drawn at about half scale, so neighbours are in sight.
- **One rule book.** The page previews a placement with the engine's own functions, so a preview cannot disagree with the result.

## Rulers

A world made for play carries `state.game`. An order from a person and an order from an AI go through the same function, `obey()`, which either does it or returns the reason it cannot be done. There are no miracles in these worlds.

- **Treaties need both sides.** You write, they answer. AI rulers weigh opinion, trust, relative strength and who they fear, and tell you which it was. Attack an ally and every court that sees it trusts you less.
- **War is fought on the map.** Raising soldiers takes them out of the fields and money out of the war chest. Armies march along real paths, cross water only in ships, and besiege towns against their walls and garrison. Fleets off a harbour cut its sea trade.
- **Weapons.** Workshops in the towns you govern turn ore, coal, planks, tools, steel and machines into weapons for one armoury. New soldiers take from it, armies resting in your towns are re-armed, and a fully armed force fights half as hard again. Other realms keep smiths too, under the same rule.
- **Kinds of army.** Archers, cavalry and siege engines give way to artillery, tanks, planes, air defence, missiles and warships as technology grows. A table in `units.ts` says how well each fights each, and a battle weighs it by what stands on the other side. Every town makes a few; a stables, tank factory, aircraft works or naval yard in a town you govern makes many. They wait in a reserve until you give them to an army, and an army takes only what its soldiers can supply. Planes strike within about 1,300 km of their army on Earth, missiles within 3,200 km of your towns, and air defence stops part of both.
- **Raw materials.** Horses, iron, coal and oil come from the fields on a realm's own land. Building and running machines uses them up, and so does industry. Realms with a trade pact or alliance sell their surplus to each other each year, in rounds, so that no buyer empties the market. War, an embargo or a blockade of every harbour cuts a realm off: its workshops slow, its tanks fight at a fraction of their strength and its planes stay down. AI rulers look for treaties with those who have what they lack, or take it.
- **Ages that are earned.** New worlds start in the stone age, where every people knows the same few things. The next age has to be entered: its goals are discoveries, people, towns, coin and one thing of its own, such as a treaty, schools, coal or oil. Nothing of a later age can be learned before. AI rulers climb by the same rules (`src/engine/ages.ts`), so it is a race. No one makes war on a stone age people in the first 140 years. The next goal stands on the map, the Ages page shows what is missing and what the next age opens, and pages such as Government and Resources appear when there is something on them. Worlds where ages come by themselves, and today's countries, can still be chosen.
- **War that speaks.** The game says when an enemy army sets out for one of your towns, how strong it is, how many guard the town and when it arrives, and draws its way on the map. Every battle of yours is told with its numbers, and the War page keeps a diary. Notices stay until they are dealt with.
- **A clock to follow.** A year takes 14, 7, 2.4 or 0.6 seconds, in a town and on the map alike. When you play alone it stops by itself for a war, a siege, a lost town, a letter that needs an answer or an age that can be entered. This can be turned off under Realm.
- **A guided start.** Newcomers are walked through their first year in their own country, one step at a time: throne, time, taxes, a town, homes, study, letters, a pact, supplies, soldiers and an order to march. A ring marks what to click, and a step is done when the player has really done it. Steps that make no sense for a country wait or stand aside. It changes no rule, works in shared worlds, and can be put away or started again under Realm. The steps live in `src/ui/guide.ts`, and the tests put every suggestion to the engine for every country.
- **Regents.** If you fall silent, an AI can mind the realm. It defends and answers letters, and never starts a war in your name.

## Shared worlds

Every browser runs the whole simulation. Only orders travel, each stamped with a moment in world time.

- **Late orders rewind the world.** A copy that receives an order from its past goes back to just before it and replays. Orders have one agreed sequence, so all copies end up identical. Copies compare fingerprints as they go, and one that drifts reads the record again.
- **Two paths.** Live presence carries recent orders within a fraction of a second. A log that only its owner can write carries them for good, and rebuilds the world for anyone who joins later.
- **Time.** The longest-present player who can store the record keeps the clock. With no such player here, the world sleeps.
- **Guests.** Someone who can open the page but not write to it plays under a separate `~name`, and the timekeeper stores their orders. Nobody can sign for a player who has a log of their own.
- **Limits.** This is built for people who trust each other. The page cannot stop a modified client from dating its own orders in the past, from reading the whole world state, or, if it may write, from signing for a guest.

`src/ui/net.ts` needs only a small document store and a presence channel, described by the interfaces at its top. On claude.ai the page's own storage provides both. `test/mock-claude.js` shows the smallest stand-in, and a server of your own would implement the same two.

## The real Earth

`scripts/earth.py` turns open data into `src/engine/earthdata.ts`: height, climate, great rivers and countries on a grid of one degree, and 1,200 cities. `src/engine/earth.ts` reads that into cells of any size, then keeps the straits open that a coarse grid would close, keeps apart the coasts it would fuse, and joins Panama and Suez.

What is real: coasts, heights, climate zones, main rivers, larger ore and oil fields, borders, cities, capitals, population, income group. Borders are drawn as the Natural Earth dataset draws them. What is invented: leaders, faiths, languages of names, armies, opinions and everything that happens after the first day. Where the model cannot feed a country as it really is, its fields are made richer or its people fewer.

Sources and licences are in `NOTICE.md`.

## The models

| System | Rule |
|---|---|
| Food | Output saturates with labour: `K(1 - exp(-L·p/K))`. `K` depends on land, soil, technology and weather |
| Population | Three age groups. Crowding and hunger slow births; schooling, income and medicine drive the demographic transition |
| Markets | Six goods. Price follows (demand/supply)^0.6 and trade follows price gaps less transport and tariffs |
| Collapse | After Turchin's political stress index: popular distress × rival elites × state weakness |
| Government | Each form has an appeal to five power blocs. When the balance shifts, reform follows; under stress, revolt does |
| Technology | 62 technologies with prerequisites and raw materials. Contact makes known ideas cheaper |
| Climate | Natural swings, eruptions, and greenhouse warming with a lag |

The constants were tuned by hand until eras, population and income looked roughly like Earth's. This is a sandbox for exploring mechanisms, not a calibrated forecast.

## Departures from the first plan

- **TypeScript engine instead of Python.** The same code runs in the page, in workers and in Node, so forks are instant and need no server.
- **No FastAPI, PostgreSQL or Redis.** Shared worlds run in lockstep in the browsers and store only orders, so there is no game server to run. A public game with strangers in it would need one, to judge orders where players cannot reach.
- **No Next.js or Recharts.** The page is plain modules, and charts are small SVG functions.

## Not built yet

Sound, bridges, rotating buildings by hand, individual families (only ruling houses are tracked by name), an authoritative server, and calibration against historical data.
