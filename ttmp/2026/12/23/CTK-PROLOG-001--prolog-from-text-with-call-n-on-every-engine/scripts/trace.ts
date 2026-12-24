// The functions that a run enters, with the registers in words from the start of their areas.
import { answers, engines, Uncaught } from '../apps/prolog/src/index.ts';
import { build } from './solve.ts';
export function trace(p: string, q: string, o: any = {}) {
  const c = build(p, q, { options: { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 16, trace: 100000, ...o } }), e = engines.wasm(c.program, c.at.end);
  let end = ''; try { answers(c, e, o.limit ?? 10); } catch (x) { end = x instanceof Uncaught ? 'error' : (x as Error).message; }
  const byIndex = new Map(c.program.ir.fns.map(f => [f.meta.index, f.name])), slots = (c.program.module as any).elems[0].init.map((x: any) => x[0].x), dv = e.memory(), { at } = c, out = [];
  for (let a = at.log, last = dv.getInt32(at.noted, true); a < last; a += 24) {
    const [f, E, cp, b, tr, h] = [0, 4, 8, 12, 16, 20].map(k => dv.getInt32(a + k, true));
    out.push({ name: byIndex.get(f)!, e: (E - at.env) / 4, cp: byIndex.get(slots[cp]), b: (b - at.choice) / 4, tr: (tr - at.trail) / 4, h: (h - at.heap) / 4 });
  }
  return { rows: out, end };
}
if (process.argv[2]) { const { rows, end } = trace(process.argv[2], process.argv[3], { limit: 10 }); for (const r of rows.slice(0, +(process.argv[4] ?? 60))) console.log(`${r.name.padEnd(24)} E ${String(r.e).padEnd(4)} CP ${String(r.cp).padEnd(14)} B ${String(r.b).padEnd(4)} trail ${String(r.tr).padEnd(3)} H ${r.h}`); console.log(end); }
