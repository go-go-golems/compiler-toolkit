// Part B. `without`: programs without sums, before and after it. `sums`: one edge more and one less for relations that count
// and add up, against starting again.
// From the repository root: node --expose-gc --conditions=ctk-source <this file> without <folder with the source at the end of part A>
//                           node --expose-gc --conditions=ctk-source <this file> sums
import { resolve } from 'node:path';
import { RULES, edges, facts, median, ms, time } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';
import type { Edge } from '../../CTK-DATALOG-004--datalog-removing-facts-by-height/scripts/graphs.ts';

const load = async (folder: string) => ({ ...await import(folder + '/index.ts'), ...await import(folder + '/mid.ts') }) as typeof import('../../../../../../apps/datalog/src/index.ts') & typeof import('../../../../../../apps/datalog/src/mid.ts');
const now = await load(resolve(import.meta.dirname, '../../../../../../apps/datalog/src')), rows = 2 ** 21, [mode, before] = process.argv.slice(2);
const weighted = (list: readonly Edge[]) => list.map((e, i) => [...e, BigInt(1 + i * 7 % 20)] as const);
type Program = [name: string, rules: string, list: readonly (readonly (string | bigint)[])[]];
type App = typeof now;
const databases: [string, (a: App, source: string) => any][] = [
  ['database', ({ datalog }, s) => datalog.open(datalog.compiler(s, i => i.input('closed', 1)).get('program'))],
  ['database, starting again', ({ datalog }, s) => datalog.open(datalog.compiler(s, i => i.input('closed', 1)).get('program'), { repair: 0 })],
  ['memory, plain', ({ datalog, open, withMid }, s) => open(withMid(datalog.compiler(s, i => i.input('closed', 1)), { rows }).get('mid'))],
  ['memory, repairs', ({ datalog, open, withMid }, s) => open(withMid(datalog.compiler(s, i => i.input('closed', 1)), { rows, repairs: true }).get('mid'))],
  ['memory, starting again', ({ datalog, open, withMid }, s) => open(withMid(datalog.compiler(s, i => i.input('closed', 1)), { rows, repairs: true }).get('mid'), { repair: 0 })],
];
const show = (t: number) => (t < 1 ? `${(1000 * t).toFixed(t < .01 ? 1 : 0)} µs` : `${ms(t)} ms`).padStart(8);
/** Medians: the first evaluation, one edge more and one less. In linear memory only the generated code is timed. */
function measure(app: App, [name, rules, list]: Program, [which, make]: typeof databases[number], rounds: number) {
  const source = facts(list) + rules, times: number[][] = [[], [], []], own = which.startsWith('memory');
  let size = 0;
  for (let k = 0; k < rounds; k++) {
    globalThis.gc?.();
    let db: any;
    const t = time(() => { db = make(app, source); });
    times[0].push(own ? db.report.ms : t);
    const step = (edit: (b: any) => void) => { const t = time(() => db.apply(edit)); return own ? db.report.ms : t; };
    if (which !== 'memory, plain') step(b => b.remove('edge', ...list[1]));                    // makes heights and indexes
    for (let i = 0; i < 20; i++) {
      const row = list[11 * i + 3], other = [row[0], `n${(i * 37 + 5) % 100}`, ...row.slice(2)];
      times[1].push(step(b => b.insert('edge', ...other)));
      if (which !== 'memory, plain') times[2].push(step(b => b.remove('edge', ...row)));
    }
    size = db.report.rows;
  }
  return { size, line: times.map(t => t.length ? show(median(t)) : '-'.padStart(8)).join(' ') };
}
console.log(`${''.padEnd(58)}|    first, one more, one less   (medians)`);
if (mode === 'without') {
  const old = await load(resolve(before));
  const programs: Program[] = [
    ['paths, 1000/2000', RULES.linear, edges(1000, 2000)], ['two goals, 200/400', RULES.pairs, edges(200, 400)],
    ['open nodes, 20000/40000', 'reach(n0). reached(X) :- reach(X). reached(Y) :- reached(X), edge(X,Y), not closed(Y).', edges(20000, 40000)],
    ['distances, 20000/100000', 'm(n0, min(0)) :- edge(n0,Y,W). m(Y, min(C + W)) :- m(X, C), edge(X,Y,W).', weighted(edges(20000, 100000))],
  ];
  for (const p of programs) for (const d of databases.filter(d => !d[0].includes('again'))) for (const [when, app] of [['before', old], ['now', now], ['before', old], ['now', now]] as const)
    console.log(`${p[0].padEnd(26)}${d[0].padEnd(24)}${when.padEnd(8)}| ${measure(app, p, d, 3).line}`);
} else {
  const large = weighted(edges(20000, 100000));
  const programs: Program[] = [
    ['degree, 20000/100000', 'degree(X, count(Y)) :- edge(X,Y,W).', large], ['total, 20000/100000', 'total(X, sum(W)) :- edge(X,Y,W).', large],
    ['all edges, 100000', 'all(count(X)) :- edge(X,Y,W).', large],
    ['two steps, 20000/100000', 'two(X, count(Z)) :- edge(X,Y,V), edge(Y,Z,W).', large],
    ['reachable, 1000/2000', RULES.linear + ' reaches(X, count(Y)) :- path(X,Y).', edges(1000, 2000)], ['only paths, 1000/2000', RULES.linear, edges(1000, 2000)],
  ];
  for (const p of programs) {
    const sizes = new Set<number>();
    for (const d of databases) { const { size, line } = measure(now, p, d, 2); if (d[0] !== 'memory, plain') sizes.add(size); console.log(`${p[0].padEnd(26)}${d[0].padEnd(32)}| ${line}`); }
    if (sizes.size > 1) throw Error('other rows');
  }
}
