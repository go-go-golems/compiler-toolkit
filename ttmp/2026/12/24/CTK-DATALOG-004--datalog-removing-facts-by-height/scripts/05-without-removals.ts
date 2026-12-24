// What do heights cost a program that never removes anything? First evaluations, and batches that insert, in one process
// for each variant:
//   before   apps/datalog as it was before this ticket, in ./before (08-on-uu.sh says how to make it)
//   now      apps/datalog
//   new      the prototype: nothing per row, the heights are made at the first removal
// Commit 21afe66 also measured heights from the start, in three forms (../sources/04-uu-first-measurements.md).
// From the repository root: node --expose-gc --conditions=ctk-source <this file> VARIANT CASE [REPEAT]
//   CASE compile: only the planning of a small program
//   with REPEAT: only the work, that often, for counting instructions
import { graph, rules } from '../../../23/CTK-DATALOG-002--datalog-updates-in-linear-memory/scripts/workloads.ts';
import { RULES, edges, facts, median, ms } from './graphs.ts';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';

const [variant, what, repeat] = process.argv.slice(2);
const { datalog } = await import({ before: './before/index.ts', now: '../../../../../../apps/datalog/src/index.ts' }[variant] ?? './prototype/index.ts') as typeof import('../../../../../../apps/datalog/src/index.ts');
const next = numbers(4), weighted = (nodes: number, count: number) => facts(edges(nodes, count).map(e => [...e, BigInt(1 + Math.floor(next() * 99))]));
const texts: Record<string, () => string> = {
  linear: () => graph(400, 800, 1).facts('path, linear') + rules['path, linear'],
  pairs: () => graph(200, 400, 1).facts('path, two recursive goals') + rules['path, two recursive goals'],
  generation: () => graph(400, 800, 1).facts('same generation') + rules['same generation'],
  both: () => facts(edges(250, 500)) + RULES.both,
  distances: () => weighted(150, 1500) + 'dist(X,Y,min(W)) :- edge(X,Y,W). dist(X,Z,min(C + W)) :- dist(X,Y,C), edge(Y,Z,W).',
  compile: () => facts(edges(5, 5)) + rules['same generation'] + 'far(X,Y) :- edge(X,Z), edge(Z,Y), not edge(X,Y).',
  small: () => facts(edges(30, 40)) + RULES.linear,
};
const program = datalog.compiler(texts[what === 'insertions' ? 'linear' : what]()).get('program');
const extra = edges(400, 60, 77);
const open = () => datalog.open(program);
const work = what === 'compile' ? () => { datalog.compiler(texts.compile()).get('program'); return open(); } : what === 'insertions' ? (() => { let db = open(), k = 0; return () => { if (k === extra.length) { db = open(); k = 0; } const e = extra[k++]; db.apply(b => b.insert('edge', ...e)); return db; }; })() : open;
if (repeat) for (let k = 0; k < Number(repeat); k++) work();
else {
  const times: number[] = [], runs = what === 'insertions' ? 60 : what === 'compile' ? 200 : 9;
  for (let k = 0; k < runs; k++) { globalThis.gc!(); const t = performance.now(); work(); times.push(performance.now() - t); }
  let live: ReturnType<typeof open> | undefined;
  globalThis.gc!(); globalThis.gc!();
  const before = process.memoryUsage().heapUsed;
  live = open(); globalThis.gc!(); globalThis.gc!();
  const rows = live.report.rows, bytes = process.memoryUsage().heapUsed - before;
  console.log(`${what.padEnd(11)} ${variant.padEnd(6)} median ${ms(median(times)).padStart(6)} ms, best ${ms(Math.min(...times)).padStart(6)}, ${(bytes / rows).toFixed(0).padStart(4)} bytes for each of ${rows} rows`);
}
