import test from 'node:test';
import assert from 'node:assert/strict';
import { Timeline } from '../src/engine/timeline.ts';
import { DEFAULT_CONFIG } from '../src/engine/state.ts';
import { ground, layout, at as idx } from '../src/engine/city.ts';
import { N } from '../src/engine/citydata.ts';
import { Country } from '../src/ui/country.ts';
import type { CityView, View } from '../src/ui/worker.ts';

/** The street map as the page draws it: corner heights of every tile. */
function corners(G: ReturnType<typeof ground>): Float32Array { const H = new Float32Array((N + 1) ** 2); for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) { let s = 0, n = 0, flat = false; for (const [q, r] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) { if (x + q < 0 || y + r < 0 || x + q >= N || y + r >= N) continue; const i = idx(x + q, y + r); n++; if (G.kind[i] === 0) flat = true; s += G.h[i]; } H[y * (N + 1) + x] = flat ? 0 : s / n; } return H; }

for (const seed of [4711, 21, 8]) test(`towns of world ${seed} stand in one unbroken country`, () => {
  const T = new Timeline({ ...DEFAULT_CONFIG, seed, size: 20, peoples: 7, isles: 0.5, play: { start: 1 } }); T.advance(700); const S = T.sim, st = S.st, p = S.planet, all = st.towns.filter(t => t.alive), picks = [all[0], all[Math.floor(all.length / 2)], all[all.length - 1]]; let roads = 0, sails = 0, hosts = 0;
  for (const t of picks) {
    const p0 = st.civs[t.civ]; T.command({ t: 'rule', y: 0, k: 0, civ: t.civ, a: ['claim'], p: `p${t.civ}`, n: t.id * 9 + 1 }); T.command({ t: 'city', y: 0, k: 0, town: t.id, a: ['charter', 1], p: `p${t.civ}`, n: t.id * 9 + 2 }); const c = S.cityOf(t.id); assert.ok(c, `${t.name} of ${p0.name} is governed`);
    const G = ground(p, seed, t.cell), H = corners(G), L = layout(S, c!), v = { owner: st.owner, wood: st.wood, towns: all, civs: st.civs, routes: st.routes.filter(r => r.live), rels: Object.values(st.rels), cities: st.gov!.cities.map(x => x.town) } as unknown as View, cv = { town: t, civ: st.civs[t.civ], city: c, near: [], forces: st.game!.forces, offers: [], year: st.year } as unknown as CityView;
    const C = new Country(), lift = (x: number, z: number) => { const i = idx(Math.max(0, Math.min(N - 1, Math.floor(x))), Math.max(0, Math.min(N - 1, Math.floor(z)))); return G.kind[i] === 2 ? G.h[i] : G.kind[i] === 1 ? -0.16 : 0; }; C.show(p, seed, cv, v, G, H, L, lift); C.frame(3, 0.016);
    // the land outside begins exactly where the street map ends, and has no holes
    const pos = (C.group.children.map(o => o as { geometry?: { index?: unknown; attributes: { position: { array: Float32Array } } } }).find(o => o.geometry?.index && o.geometry.attributes.position.array.length > 100000)!).geometry!.attributes.position.array; let edge = 0; for (let i = 0; i < pos.length; i += 3) { assert.ok(Number.isFinite(pos[i + 1])); const x = pos[i], z = pos[i + 2]; if (x >= 0 && z >= 0 && x <= N && z <= N && (x === 0 || z === 0 || x === N || z === N) && Number.isInteger(x) && Number.isInteger(z)) { edge++; assert.ok(Math.abs(pos[i + 1] - H[z * (N + 1) + x]) < 1e-5, `seam at ${x},${z}`); } } assert.equal(edge, 4 * N);
    // neighbours lie in their true direction and in true order of distance
    const P = p.pos, a = t.cell * 3, dot = (j: number) => P[j * 3] * P[a] + P[j * 3 + 1] * P[a + 1] + P[j * 3 + 2] * P[a + 2]; assert.ok(C.near.length > 0 || all.length < 3, 'someone lives in sight'); const true_ = C.near.map(o => Math.acos(Math.min(1, dot(st.towns[o.id].cell)))); for (let k = 1; k < true_.length; k++) assert.ok(true_[k] >= true_[k - 1] - 1e-9, 'nearest first');
    for (const o of C.near) { const j = st.towns[o.id].cell, north = P[j * 3 + 1] - P[a + 1] * dot(j) > 0; if (Math.abs(o.z - N / 2) > 25) assert.equal(o.z < N / 2, north, `${st.towns[o.id].name} is to the ${o.way}`); assert.ok(Math.hypot(o.x - N / 2, o.z - N / 2) > N / 2, 'nobody stands inside our streets'); }
    // what moves is where the world says it is
    const inner = C as unknown as { movers: { ship: boolean; p: { x: number; y: number; z: number }[] }[]; hosts: { f: { id: number } }[] }; for (const m of inner.movers) { m.ship ? sails++ : roads++; for (const q of m.p) assert.ok(Number.isFinite(q.x + q.y + q.z)); if (m.ship) for (const q of m.p) assert.ok(Math.abs(q.y + 0.18) < 1e-6, 'ships sail on the water'); } hosts += inner.hosts.length; for (const m of C.marks) assert.ok(Number.isFinite(m.p.x + m.p.y + m.p.z), m.title);
  }
  assert.ok(roads > 0, 'roads lead out'); assert.ok(roads + sails + hosts > 3);
});
