/** The Histomap: every civilization's share of humanity through time. It is also the scrubber. */
import type { Series } from '../engine/timeline.ts';
import type { Civ, HistoryEvent } from '../engine/state.ts';
import { HUES } from './globe.ts';

/** Children sit beside their parents, so a split looks like a split. */
export function lineage(civs: Civ[]): number[] { const kids = new Map<number, number[]>(); for (const c of civs) { const l = kids.get(c.parent); if (l) l.push(c.id); else kids.set(c.parent, [c.id]); } const out: number[] = [], go = (id: number) => { const k = kids.get(id) ?? []; k.forEach((c, i) => { if (i % 2 === 0) go(c); }); if (id >= 0) out.push(id); k.forEach((c, i) => { if (i % 2) go(c); }); }; go(-1); return out; }
const MARK: Record<string, string> = { war: '#ff6b4a', split: '#ff6b4a', fall: '#ff6b4a', plague: '#b9c95a', tech: '#ffd05c', faith: '#f0a3c5', reform: '#86cfe8', revolt: '#ff6b4a', climate: '#86cfe8', architect: '#ffffff', culture: '#f0a3c5' };

export function drawHistomap(cv: HTMLCanvasElement, s: Series, civs: Civ[], ev: HistoryEvent[], dom: [number, number], o: { from?: number; font: string; ink: string; sel: number }) {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio); if (!w || !h) return; if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext('2d')!; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h); const n = s.years.length; if (n < 2) return; const top = 9, H = h - top, X = (y: number) => ((y - dom[0]) / (dom[1] - dom[0])) * w;
  const step = Math.max(1, Math.floor(n / Math.max(200, w))), idx: number[] = []; for (let i = 0; i < n; i += step) if (o.from === undefined || s.years[i] >= o.from) idx.push(i); if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const order = lineage(civs), at = (id: number, i: number) => { const q = s.civ[id]; return q && i >= q.from && i - q.from < q.rows.length ? q.rows[i - q.from][0] : 0; }, tot = idx.map(i => order.reduce((a, id) => a + at(id, i), 0) || 1), base = idx.map(() => top);
  for (const id of order) {
    if (!s.civ[id]) continue; const y0 = base.slice(), y1 = idx.map((i, k) => (base[k] += (at(id, i) / tot[k]) * H)); let run: number[] = [], best = 0, bk = 0; const flush = () => { if (run.length > 1) { c.beginPath(); run.forEach((k, q) => (q ? c.lineTo : c.moveTo).call(c, X(s.years[idx[k]]), y0[k])); for (let q = run.length - 1; q >= 0; q--) c.lineTo(X(s.years[idx[run[q]]]), y1[run[q]]); c.closePath(); c.fillStyle = HUES[civs[id].hue]; c.globalAlpha = o.sel >= 0 && o.sel !== id ? 0.62 : 1; c.fill(); c.globalAlpha = 1; c.lineWidth = 0.8; c.strokeStyle = '#2a1220'; c.stroke(); } run = []; };
    idx.forEach((_, k) => { const t = y1[k] - y0[k]; if (t > 0.05) { run.push(k); } else flush(); }); flush();
    // name in the widest place with room for it
    const fs = 13; c.font = `600 ${fs}px ${o.font}`; const tw = c.measureText(civs[id].name).width + 8; idx.forEach((i, k) => { const x = X(s.years[i]); if (x < tw / 2 || x > w - tw / 2) return; let t = 1e9, mid = (y0[k] + y1[k]) / 2; for (let q = k; q >= 0 && X(s.years[idx[q]]) > x - tw / 2; q--) t = Math.min(t, y1[q] - mid, mid - y0[q]); for (let q = k; q < idx.length && X(s.years[idx[q]]) < x + tw / 2; q++) t = Math.min(t, y1[q] - mid, mid - y0[q]); if (t > best) { best = t; bk = k; } });
    if (best > fs * 0.5) { c.fillStyle = '#2a1220'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(civs[id].name, X(s.years[idx[bk]]), (y0[bk] + y1[bk]) / 2 + 0.5); }
  }
  let lx = -9; for (const e of ev) { if (e.w < 4 || (o.from !== undefined && e.y < o.from)) continue; const x = X(e.y); if (x - lx < 3 && e.k !== 'architect') continue; lx = x; c.fillStyle = MARK[e.k] ?? '#d9b7ba'; c.beginPath(); c.arc(x, 4, e.w >= 5 || e.k === 'architect' ? 3 : 2, 0, 7); c.fill(); }
}
