/**
 * AI rulers. They see what any player sees and act through the same orders. Their character comes from the
 * ruler's traits and the people's culture, so a new reign can change a country's course.
 */
import { ready } from './ages.ts';
import { clamp } from './dmath.ts';
import { TX } from './data.ts';
import { popOf } from './economy.ts';
import { barred, forcesOf, foes, friendly, game, garrison, goHome, handsOn, levyMax, march, menCost, near, obey, power, powers, quality, settle, shipCap, shipCost, trust, wall } from './game.ts';
import type { Deal, Force, Offer } from './game.ts';
import { gap } from './society.ts';
import { join, room, siegeWorth, worth } from './units.ts';
import { NR, cover, holds, lust } from './supply.ts';
import type { Sim } from './sim.ts';
import type { Civ, Settlement } from './state.ts';

export const STYLES = ['Conqueror', 'Merchant', 'Builder', 'Diplomat', 'Zealot'] as const;
export function style(S: Sim, c: Civ): number { const t = c.ruler.traits, q = c.cult, s = [t[0] * 1.15 + 0.45 * q[0], 0.42 + 0.5 * q[1] + 0.5 * t[4], 0.35 + 0.6 * t[1] - 0.3 * q[0], 0.18 + 0.8 * t[5] + 0.25 * q[1], t[2] * 0.75 + 0.55 * q[2]]; void S; return s.indexOf(Math.max(...s)); }
/** Share of the world's armed strength one realm holds. Others start to worry above a third. */
export function sway(S: Sim, c: Civ, m = powers(S), all = total(S, m)): number { return (c.alive ? m[c.id] : power(S, c)) / Math.max(1, all); }
function total(S: Sim, m: Float64Array): number { let t = 0; for (const o of S.st.civs) if (o.alive) t += m[o.id]; return t; }
const others = (S: Sim, c: Civ) => S.rels(c.id).filter(r => r.met).map(r => ({ r, o: S.st.civs[r.a === c.id ? r.b : r.a] })).filter(q => q.o.alive);
/** The realm this ruler fears most, if any. */
export function dread(S: Sim, c: Civ): { o: Civ; f: number } | null { let b: { o: Civ; f: number } | null = null; const m = powers(S), all = total(S, m), mine = c.alive ? m[c.id] : power(S, c); for (const { r, o } of others(S, c)) { if (r.ally) continue; const f = (m[o.id] / mine) * (r.war ? 1.6 : clamp(0.5 - r.view / 90, 0.05, 1.3)) * (r.border ? 1.2 : 0.7) + (sway(S, o, m, all) > 0.33 ? 0.5 : 0); if (!b || f > b.f) b = { o, f }; } return b && b.f > 0.55 ? b : null; }

/** Would this ruler say yes, and why? People see the same answer before they ask. */
export function judge(S: Sim, c: Civ, from: Civ, kind: Deal, n = 0, about = -1): [boolean, string] {
  const r = S.rel(c.id, from.id), t = trust(S, c.id, from.id), ratio = power(S, from) / power(S, c), z = style(S, c), kin = 1 - gap(c.cult, from.cult), fear = kind === 'ally' ? dread(S, c) : null, my = r.a === c.id ? r.score : -r.score;
  if (kind === 'trade') return c.laws[2] === 0 ? [false, 'Their borders are closed to trade.'] : r.view < -20 ? [false, 'They dislike you too much.'] : t < -0.5 ? [false, 'They do not trust your word.'] : [true, 'Both sides would gain.'];
  if (kind === 'ally') {
    const same = others(S, c).find(q => (q.r.war || q.o === fear?.o) && (S.peek(from.id, q.o.id)?.war || (S.peek(from.id, q.o.id)?.view ?? 0) < -15)), n2 = others(S, c).filter(q => q.r.ally).length;
    const s = r.view / 38 + t * 1.2 + (same ? 0.85 : 0) + (fear && fear.o !== from ? 0.3 * Math.min(1.5, fear.f) : 0) + (kin - 0.6) + (z === 3 ? 0.3 : z === 0 ? -0.15 : 0) - 0.4 * n2 - (sway(S, from) > 0.4 ? 0.7 : 0) + (ratio < 0.25 ? -0.3 : 0);
    if (s > 0.72) return [true, same ? `You both have cause to fear ${same.o.name}.` : t > 0.3 ? 'They trust you.' : 'They think well of you.']; return [false, t < -0.3 ? 'They remember broken promises.' : fear?.o === from ? 'You are the one they fear.' : n2 > 1 ? 'They have allies enough.' : r.view < 5 ? 'They are not fond of you. Gifts and trade would help.' : 'They see no common danger.'];
  }
  if (kind === 'peace') { const stuck = (r.quiet ?? 0) > 5, s = c.weary * 1.7 + (my < 0 ? 0.35 : 0) + (ratio > 1.5 ? 0.35 : ratio < 0.6 ? -0.35 : 0) + (stuck ? 0.4 : 0) + n * 5 - (my > 0 ? 0.1 * my : 0) - (z === 0 ? 0.18 : 0) + (S.st.year - r.war > 12 ? 0.3 : 0); return s > 0.55 ? [true, my < 0 ? 'They are losing.' : c.weary > 0.35 ? 'Their people are tired of war.' : n > 0 ? 'Your payment settles it.' : 'Neither side is getting anywhere.'] : [false, my > 0 ? 'They are winning and want more.' : S.st.year - r.war < 3 ? 'The war has only begun.' : 'They still hope to win. A payment might change their mind.']; }
  if (kind === 'tribute') { const s = ratio * 0.3 + (r.border ? 0.2 : -0.3) - 0.35 * others(S, c).filter(q => q.r.ally).length - n * 2 - c.ruler.traits[0] * 0.35; return s > 0.6 ? [true, 'They dare not refuse.'] : [false, ratio < 1.5 ? 'You do not frighten them.' : 'They would rather fight, or have friends who would.']; }
  const x = S.st.civs[about], odd = x ? power(S, x) / (power(S, c) + power(S, from)) : 9, s = 0.45 + t * 0.7 + r.view / 90 - 0.35 * Math.max(0, odd - 0.8) - c.weary * 0.8 + (z === 3 ? 0.2 : 0) + (S.peek(c.id, about)?.ally ? -0.8 : 0); return s > 0.4 ? [true, 'They keep their word.'] : [false, odd > 1.2 ? `They fear ${x?.name}.` : 'The friendship was not deep enough.'];
}

/** Letters are answered a few ticks after they arrive. */
export function answers(S: Sim) { const g = game(S), st = S.st, now = st.year * 36 + st.gov!.sub; for (const q of [...g.offers]) { if (handsOn(S, q.to) || now - (q.y * 36 + q.k) < 5) continue; g.offers.splice(g.offers.indexOf(q), 1); const c = st.civs[q.to], [yes, why] = judge(S, c, st.civs[q.from], q.kind, q.n, q.about); settle(S, q, yes, why); } }

// ------------------------------------------------------------------- a year on the throne
export function reign(S: Sim, c: Civ) {
  const pow = powers(S), sum = total(S, pow); // nothing decided below changes anyone's strength until war is declared
  const g = game(S), st = S.st, y = st.year, p = g.seats[c.id].p, minding = !!p, z = style(S, c), t = c.ruler.traits, list = others(S, c), at = list.filter(q => q.r.war), mine = power(S, c), fear = dread(S, c), say = (a: (number | string)[]) => obey(S, p, c.id, a), last = g.seats[c.id].last, turn = (y + c.id) % 3 === 0;
  /** People always get the letter. Another AI only when it might agree. */
  const worth = (o: Civ, k: Deal, n = 0) => handsOn(S, o.id) || judge(S, o, c, k, n)[0] || S.u(332, c.id, o.id) < 0.06;
  if (turn) {
    for (const { r, o } of list) { if (r.war || r.trade || (r.flow < 3 && !(S.cfg.supply && lust(S, c, o).v > 0.12)) || barred(S, c, o, r, 'trade') || r.view < -15) continue; if (S.u(320, c.id, o.id) < (S.cfg.supply && handsOn(S, o.id) ? 0.12 : 0.4) && worth(o, 'trade')) say(['offer', o.id, 'trade']); }
    const friends = list.filter(q => q.r.ally).length; if (friends < 3 && (fear || z === 3)) { let b: Civ | null = null, bs = 0.2; for (const { r, o } of list) { if (r.ally || r.war || o === fear?.o || sway(S, o, pow, sum) > 0.4) continue; const q = r.view / 45 + trust(S, c.id, o.id) + (fear && ((S.peek(o.id, fear.o.id)?.view ?? 0) < -10 || S.peek(o.id, fear.o.id)?.war) ? 0.7 : 0) + 0.25 * S.u(321, c.id, o.id); if (q > bs) { bs = q; b = o; } } if (b && S.u(322, c.id) < 0.5 && worth(b, 'ally')) say(['offer', b.id, 'ally']); }
    if (z === 0 && !minding) for (const { r, o } of list) if (!r.war && !r.ally && r.truce < y && r.border && mine > 2.2 * pow[o.id] && S.u(323, c.id, o.id) < 0.15) { say(['offer', o.id, 'tribute', 0.05]); break; }
    if (z === 3 && c.treasury > c.gdp * 0.12) { const w = list.filter(q => !q.r.war && q.r.view < 25 && q.r.view > -30).sort((a, b) => pow[b.o.id] - pow[a.o.id] || a.o.id - b.o.id)[0]; if (w && S.u(324, c.id) < 0.3) say(['gift', w.o.id, 0.3]); }
  }
  for (const { r, o } of at) { const my = r.a === c.id ? r.score : -r.score, [ok] = judge(S, c, o, 'peace'); if (ok && S.u(325, c.id, o.id) < 0.5 && worth(o, 'peace', my < -1 ? 0.04 : 0)) say(['offer', o.id, 'peace', my < -1 ? 0.04 : 0]); }

  // --- choose wars worth fighting
  if (!minding && !at.length && c.weary < 0.25 && c.pop > 3e4) {
    let b: Civ | null = null, bs = 0; for (const { r, o } of list) {
      if (r.ally || (r.truce > y && t[1] > 0.12)) continue; if (!(r.border > 0 || c.mul.sail >= 2) || mine / (mine + pow[o.id]) < 0.47) continue; const ties = others(S, o), foe = pow[o.id] + 0.6 * ties.filter(q => q.r.ally && q.o !== c).reduce((a, q) => a + pow[q.o.id], 0), odds = mine / (mine + foe), reach = r.border > 0 || c.mul.sail >= 2; if (!reach || odds < 0.47) continue;
      const s = (S.cfg.supply ? Math.min(0.75, lust(S, c, o).v * 1.25) - (r.border ? 0 : 0.12 + 0.75 * S.dist(st.towns[c.capital].cell, st.towns[o.capital].cell)) : 0) + (odds - 0.5) * 2.4 + clamp(-r.view / 70, -0.6, 1) + (c.density > 0.8 ? 0.25 : 0) + (z === 0 ? 0.45 : z === 4 && o.faith !== c.faith ? 0.35 : z === 1 ? -0.2 : z === 3 ? -0.35 : 0) + 0.35 * (t[0] - 0.5) + 0.3 * c.cult[0] + (sway(S, o, pow, sum) > 0.35 ? 0.35 : 0) - (r.trade ? 0.2 : 0) + 0.06 * Math.min(5, r.border) + (fear?.o === o && odds > 0.5 ? 0.3 : 0) - 0.4 * ties.filter(q => q.r.war).length - (y - o.born < 25 && o.parent !== c.id ? 0.7 : 0) - (o.tech[TX.fission] && c.tech[TX.fission] ? 3 : 0) + 0.3 * S.u(326, c.id, o.id); if (s > bs) { bs = s; b = o; }
    }
    if (b && bs > 0.7 && S.u(327, c.id) < 0.22 * S.cfg.conflict * (bs - 0.45)) say(['war', b.id]);
  }
  arm(S, c, at.map(q => q.o), fear?.f ?? 0, say); command(S, c, at.map(q => q.o));
  // --- plant flags on empty shores
  if (!at.length && c.treasury > c.gdp * 0.05 && c.pop > 2e4 && S.u(328, c.id) < (z === 2 || z === 1 ? 0.12 : 0.06)) { const cap = S.townsOf(c.id)[S.h(329, c.id) % c.towns], range = 0.2 + 0.09 * c.mul.sail; let bc = -1, bv = 1.05; for (let q = 0; q < 160; q++) { const i = S.h(330, c.id, q) % S.planet.n; if (!S.planet.land[i] || st.owner[i] >= 0 || S.dist(i, cap.cell) > range) continue; const v = S.site(i) + (S.planet.coast[i] ? 0.15 : 0); if (v > bv && !S.live().some(w => S.dist(w.cell, i) < S.cell * 2.6)) { bv = v; bc = i; } } if (bc >= 0) say(['colony', bc]); }
  if (S.cfg.ages && S.u(333, c.id) < 0.4 && ready(S, c)) say(['advance']);
  if (minding) g.seats[c.id].last = last; // a regent's orders do not count as the player's return
}

/** Levies and shipyards, within what the treasury can carry. */
function arm(S: Sim, c: Civ, war: Civ[], fear: number, say: (a: (number | string)[]) => string | null) {
  const fs = forcesOf(S, c.id), men = fs.reduce((a, f) => a + f.men, 0), adults = c.pop * 0.56, aim = adults * (war.length ? 0.032 : fear > 1 ? 0.016 : 0.007) * (0.8 + 0.5 * c.ruler.traits[0]), front = war.length ? near(S, S.st.towns[c.capital].cell, t => war.some(o => o.id === t.civ)) : null;
  if (men > aim * 1.7 && !war.length) { const f = fs.filter(q => q.men > 0 && !q.path.length).sort((a, b) => a.men - b.men || a.id - b.id)[0]; if (f && fs.length > 1) say(['disband', f.id]); }
  else if (men < aim && c.treasury > menCost(c, 400) * 2) { const t = S.townsOf(c.id).filter(q => levyMax(S, q) >= 200 && q.unrest < 0.6).sort((a, b) => (front ? S.dist(a.cell, front.cell) - S.dist(b.cell, front.cell) : 0) * 3 + (levyMax(S, b) - levyMax(S, a)) / Math.max(1, adults * 0.02) || a.id - b.id)[0]; if (t) say(['raise', t.id, Math.floor(Math.min(levyMax(S, t), aim - men + 200, (c.treasury * 0.7) / (0.35 * Math.max(1, c.wage))))]); }
  if (c.mul.sail < 1) return; const ships = fs.reduce((a, f) => a + f.ships, 0), cap = 3 + Math.floor(c.towns / 2) + c.mul.sail * 2, sea = war.some(o => !S.peek(c.id, o.id)?.border || S.townsOf(o.id).every(t => t.coastal)), coast = S.townsOf(c.id).filter(t => t.coastal), want = Math.min(cap, (sea ? Math.ceil(aim / shipCap(c)) + 1 : 0) + (coast.length > c.towns * 0.4 ? 1 + Math.floor(coast.length / 4) : 0)); if (!war.length && ships > want * 1.5 + 1) { const f = fs.filter(q => q.ships > 0 && q.men < 1 && !q.path.length).sort((a, b) => a.ships - b.ships || a.id - b.id)[0]; if (f) say(['disband', f.id]); } if (ships < want && coast.length && c.treasury > shipCost(c, 1) * 1.6) { const t = coast.sort((a, b) => (front ? S.dist(a.cell, front.cell) - S.dist(b.cell, front.cell) : popOf(b) - popOf(a)) || a.id - b.id)[0]; say(['ships', t.id, Math.max(1, Math.min(3, want - ships, Math.floor((c.treasury * 0.6) / shipCost(c, 1))))]); }
}

/** The resource this realm lacks most, or -1. */
function wanted(S: Sim, c: Civ): number { const b = game(S).seats[c.id].books; let r = -1, v = 0.3; if (b) for (let q = 0; q < NR; q++) { const m = 1 - cover(b[q]); if (m > v) { v = m; r = q; } } return r; }
/** Where every force should stand. */
function command(S: Sim, c: Civ, war: Civ[]) {
  const st = S.st, g = game(S), fs = forcesOf(S, c.id).filter(f => !f.ready), q0 = quality(S, c); if (!fs.length) return; const foe = (id: number) => war.some(o => o.id === id);
  // defend first: a hostile army near one of our towns
  const danger: { t: Settlement; m: number }[] = []; for (const e of g.forces) { if (!foe(e.civ) || e.men < 50) continue; const t = near(S, e.cell, q => q.civ === c.id); if (t && (e.goal === t.id || S.dist(t.cell, e.cell) < S.cell * 3)) danger.push({ t, m: (e.men + (e.u ? worth(e.u) : 0)) * quality(S, st.civs[e.civ]) }); }
  for (const d of danger) { const f = fs.filter(q => q.men > 50 && q.goal < 0).sort((a, b) => S.dist(a.cell, d.t.cell) - S.dist(b.cell, d.t.cell) || a.id - b.id)[0]; if (f && (f.men + (f.u ? worth(f.u) : 0)) * q0 + garrison(d.t) * q0 * wall(S, d.t) > d.m * 0.6 && f.cell !== d.t.cell) march(S, f, d.t.cell); if (f) f.prog += 0; }
  const threatened = new Set(danger.map(d => d.t.cell)); const idle = fs.filter(f => !f.path.length && f.goal < 0 && !threatened.has(f.cell)); if (!war.length) { for (const f of idle) { const t = st.owner[f.cell]; if (t < 0 || !friendly(S, f.civ, st.towns[t].civ)) goHome(S, f); } return; }
  const main = idle.filter(f => f.men > 0).sort((a, b) => b.men - a.men || a.id - b.id); if (!main.length) { for (const f of idle) if (f.ships > 0 && f.men < 1) prowl(S, c, f, war); return; }
  const lead = main[0]; for (const f of main.slice(1)) if (S.dist(f.cell, lead.cell) < 0.5 && f.men < lead.men && !st.towns.some(t => t.alive && t.cell === f.cell && threatened.has(t.cell))) march(S, f, lead.cell);
  const my = (lead.men + (lead.u ? siegeWorth(lead.u) : 0)) * q0 * (0.6 + 0.4 * lead.grit), dry = S.cfg.supply ? wanted(S, c) : -1, goals = S.live().filter(t => foe(t.civ)).map(t => { const o = st.civs[t.civ], D = (garrison(t) + 30) * quality(S, o) * wall(S, t), odds = my / (my + D); return { t, odds, v: (dry >= 0 && holds(S, t.cells, dry) ? 0.6 : 0) + odds * 2 + Math.min(1, popOf(t) / Math.max(1, c.pop * 0.2)) * 0.5 - S.dist(t.cell, lead.cell) * 3.2 - (st.civs[t.civ].capital === t.id ? -0.15 : 0) }; }).filter(q => q.odds > 0.56 - 0.1 * c.ruler.traits[0]).sort((a, b) => b.v - a.v || a.t.id - b.t.id).slice(0, 3);
  for (const q of goals) { if (!march(S, lead, q.t.cell)) return; const need = Math.ceil((S.cfg.units ? room(lead) : lead.men) / shipCap(c)), port = near(S, lead.cell, t => t.civ === c.id && t.coastal), fl = fs.find(f => f.ships >= need && !f.path.length && f.men < 1); if (port && fl) { if (lead.cell === port.cell && fl.cell === port.cell) { lead.ships += fl.ships; if (fl.u) join(lead, fl); fl.ships = 0; fl.men = 0; if (!march(S, lead, q.t.cell)) return; } else { if (lead.cell !== port.cell) march(S, lead, port.cell); if (fl.cell !== port.cell) march(S, fl, port.cell); return; } } }
  for (const f of idle) if (f.ships > 0 && f.men < 1 && !f.path.length) prowl(S, c, f, war);
}
/** Idle fleets lie off enemy harbours. */
function prowl(S: Sim, c: Civ, f: Force, war: Civ[]) { const t = near(S, f.cell, q => q.coastal && war.some(o => o.id === q.civ)); if (!t || S.u(331, f.id) < 0.5) return; for (let q = 0; q < 6; q++) { const j = S.planet.nbr[t.cell * 6 + q]; if (j >= 0 && !S.planet.land[j]) { march(S, f, j); return; } } void c; void foes; }
export type { Offer };
