// The seven programs, main and the prototype alternately in one process: microseconds, best and median of 30 samples.
import * as proto from '../apps/prolog/src/index.ts';
import { PROGRAMS } from '../apps/prolog/bench/programs.mjs';
import { load } from '../apps/prolog/test/reference.ts';
const base = await import('../apps/prolog-base/src/index.ts');
for (const engine of ['wasm', 'native']) for (const [name, { p, q, all }] of Object.entries(PROGRAMS)) {
  const { clauses, goals } = load(p, all ? q.replace(/\.$/, ', fail.') : q), cl = clauses.map(c => ({ head: c.head, body: c.body }));
  const row = ([['main', base], ['prototype', proto]] as [string, any][]).map(([v, m]) => { const c = m.compile(cl, goals); m.optimize(c); const e = m.engines[engine](c.program, c.at.end); return { v, e, t: [] as number[] }; });
  let n = 1; for (;;) { const s = performance.now(); row[0].e.bench(n); if (performance.now() - s > 15) break; n *= 2; }
  for (let i = 0; i < 30; i++) for (const r of i % 2 ? row : [...row].reverse()) { const s = performance.now(); r.e.bench(n); r.t.push((performance.now() - s) / n * 1000); }
  console.log(engine.padEnd(7), name.padEnd(7), row.map(r => { r.t.sort((a, b) => a - b); return `${r.v} ${r.t[0].toFixed(2)} ${r.t[15].toFixed(2)}`; }).join('   '));
  row.forEach(r => r.e.close());
}
