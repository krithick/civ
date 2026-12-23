# Civilization Architect

A living-world civilization simulator with a city builder inside it. Peoples settle a generated planet, then farm, trade, invent, fight, split and fall for thousands of years. You can watch, rewind, intervene, or branch history and compare two timelines side by side. Step into any town and you build it tile by tile.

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
| `node src/lab/city.ts 1931 200 60 0 0 --map --why` | A steward plays a town: seed, start year, years, plan (1 as it stands, 0 bare ground), size rank |

## How it fits together

```
src/engine/   pure simulation, no DOM, no clock, no Math.random
  planet      geodesic grid, plates, winds and rain, rivers, biomes, deposits
  economy     climate, farming, extraction, crafts, prices, trade, births and deaths, disease, soil and forest
  society     happiness, power blocs, stress, government, rulers, laws, science, culture, faith
  diplomacy   contact, opinion, treaties, war, conquest, union
  sim         owns the state, orders the yearly step, applies commands
  citydata    goods, citizen classes, buildings, goals
  city        the tile city: ground, streets, production, homes, trade, fire, links to the world
  steward     rule-based planner: lays out standing towns, builds while you are away, plays the balance tests
  timeline    snapshots, rewind, fork, luck ensembles, save codes
src/ui/       worker host, Three.js globe, Histomap timeline, eight screens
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

- **Chains.** 21 goods and 46 kinds of building, for example farm, mill, bakery, or ore and coal to steel to machines to electronics.
- **Classes.** Settlers, commoners, artisans, burghers, engineers, citizens. Each eats more goods, needs more services and supplies its own kind of worker, so you cannot upgrade everyone.
- **Streets.** Everything must connect to the town hall. Services reach along streets, carts lose time to distance and jams, smoke lowers land value, fire spreads.
- **One rule book.** The page previews a placement with the engine's own functions, so a preview cannot disagree with the result.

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
- **No FastAPI, PostgreSQL or Redis yet.** Nothing needs them until worlds are shared between people. The engine is already isolated for that: a server would store `(config, commands)`.
- **No Next.js or Recharts.** The page is plain modules, and charts are small SVG functions.

## Not built yet

Sound, bridges, rotating buildings by hand, individual families (only ruling houses are tracked by name), shared worlds, and calibration against historical data.
