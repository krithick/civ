/** Promise wrapper around a timeline worker, with a same-thread fallback. */
import { makeHost } from './worker.ts';
import type { Answer, Ask } from './worker.ts';

export class Host {
  private w: Worker | null = null; private n = 0; private wait = new Map<number, (a: Answer) => void>(); private local: ReturnType<typeof makeHost> | null = null;
  constructor() {
    try {
      this.w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.w.onmessage = e => { const f = this.wait.get(e.data.id); this.wait.delete(e.data.id); f?.(e.data.ans); };
      this.w.onerror = () => { this.w?.terminate(); this.w = null; this.fallback(); };
    } catch { this.local = makeHost(); }
  }
  private queue: [number, Ask][] = [];
  /** A worker that never started: answer what it was asked from this thread. */
  private fallback() { this.local = makeHost(); for (const [id, ask] of this.queue) if (this.wait.has(id)) { const f = this.wait.get(id)!; this.wait.delete(id); f(this.run(ask)); } this.queue = []; }
  private run(ask: Ask): Answer { try { return structuredClone(this.local!(ask)); } catch (x) { return { m: 'error', text: x instanceof Error ? x.message : String(x) }; } }
  async ask<M extends Answer['m']>(want: M, ask: Ask): Promise<Extract<Answer, { m: M }>> {
    const a = await (this.local ? new Promise<Answer>(r => setTimeout(() => r(this.run(ask)), 0)) : new Promise<Answer>(r => { const id = ++this.n; this.wait.set(id, r); if (this.queue.length < 6) this.queue.push([id, ask]); this.w!.postMessage({ id, ask }); }));
    if (a.m === 'error') throw new Error(a.text);
    if (a.m !== want) throw new Error(`expected ${want}, got ${a.m}`);
    return a as Extract<Answer, { m: M }>;
  }
  end() { this.w?.terminate(); this.w = null; this.local = null; }
}
