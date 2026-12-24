// The app before this ticket (sources/before, commit 7bb2556) and now, in one process.
//   node --conditions=ctk-source --stack-size=4000 13-before-and-after.ts size     size and build time
//   node --conditions=ctk-source --stack-size=4000 13-before-and-after.ts speed    the seven programs, about a minute
// speed builds each version three times and runs all six in turns: where the engine puts the code can matter as much as
// the code, and then the three numbers of one version differ.
import * as before from '../sources/before/index.ts';
import * as now from '../../../../../../apps/prolog/src/index.ts';
import { PROGRAMS } from '../../../../../../apps/prolog/bench/programs.mjs';
import { load } from '../../../../../../apps/prolog/test/reference.ts';
import { library, Prolog, read } from '../../../../../../apps/prolog/test/solve.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const [what = 'size', only] = process.argv.slice(2), versions = { before, now } as Record<string, any>;
const conjuncts = (t: any): any[] => t.name === ',' ? t.args.flatMap(conjuncts) : [t];
const goal = (text: string) => conjuncts(new Prolog.Reader(text).query().term);
const middle = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
if (what === 'size') {
  // the last two rows: all seven programs in one text, asked for one of them, and the same goal as a term
  const all = Object.values(PROGRAMS).map((x, i) => x.p.replace(/\b(app|select|member|range)\(/g, `$1${i}(`)).join('\n');
  const rows = [...Object.entries(PROGRAMS).map(([name, { p, q }]) => [name, p, q]), ['all, nrev', all, 'nrev([1,2,3], R)'], ['all, G', all, 'G = nrev([1,2,3], R), G']];
  console.log('| Program | Before | Now | With goals that are terms |\n|---|---:|---:|---:|');
  for (const [name, p, q] of rows) {
    const { clauses } = read(p), goals = goal(q), cells: string[] = [];
    for (const [v, goals1] of [['before', goals], ['now', goals], ['now', [...goals, ...goal('( true ; call(_) )')]]] as const) {
      if (name === 'all, G' && goals1 === goals && v === 'before') { cells.push('refused'); continue; }
      if (name === 'all, G' && goals1 !== goals) { cells.push(''); continue; }
      const times: number[] = []; let bytes = 0, functions = 0;
      for (let i = 0; i < 7; i++) {
        const t = performance.now(), c = versions[v].compile(clauses, goals1, { library });
        versions[v].optimize(c);
        bytes = wasmBinary(c.program).length;
        times.push(performance.now() - t);
        functions = c.program.ir.fns.length;
      }
      cells.push(`${bytes} B, ${functions} functions, ${middle(times.slice(2)).toFixed(0)} ms`);
    }
    console.log(`| ${name} | ${cells.join(' | ')} |`);
  }
} else {
  console.log('| Engine | Program | Before, µs | Now, µs | Best / best | Middle / middle |\n|---|---|---:|---:|---:|---:|');
  for (const engine of ['wasm', 'native']) for (const [name, { p, q, all }] of Object.entries(PROGRAMS)) {
    if (only && !only.split(',').includes(name)) continue;
    const { clauses, goals } = load(p, all ? q.replace(/\.$/, ', fail.') : q), plain = clauses.map(c => ({ head: c.head, body: c.body }));
    const runs = [0, 1, 2].flatMap(() => Object.entries(versions).map(([v, m]) => { const c = m.compile(plain, goals); m.optimize(c); return { v, best: Infinity, e: m.engines[engine](c.program, c.at.end) }; }));
    let n = 1;
    const time = (e: any) => { const t = performance.now(); e.bench(n); return performance.now() - t; };
    while (time(runs[0].e) < 20) n *= 2;
    for (let i = 0; i < 18; i++) for (const k of runs.keys()) { const r = runs[(k + i) % 6]; r.best = Math.min(r.best, time(r.e) / n * 1000); }
    const of = (v: string) => runs.filter(r => r.v === v).map(r => r.best).sort((a, b) => a - b), [a, b] = [of('before'), of('now')], show = (xs: number[]) => xs.map(x => x.toPrecision(3)).join(' ');
    console.log(`| ${engine} | ${name} | ${show(a)} | ${show(b)} | ${(b[0] / a[0]).toFixed(3)} | ${(b[1] / a[1]).toFixed(3)} |`);
    for (const { e } of runs) e.close();
  }
}
