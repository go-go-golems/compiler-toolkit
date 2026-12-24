// The app before this ticket and after it, alternately in one process: the first evaluation and one more edge, in the
// database and in linear memory as Wasm. Before, linear memory had no updates: one more edge is lower, build and evaluate again.
// From the repository root: git archive 7bb2556 apps/datalog | tar x -C OLD; ln -s $PWD/node_modules OLD/node_modules
//   node --conditions=ctk-source <this file> OLD
import { resolve } from 'node:path';
import * as after from '../../../../../../apps/datalog/src/index.ts';
import * as afterMid from '../../../../../../apps/datalog/src/mid.ts';
import { answer, graph, median, now, rules } from './workloads.ts';
import type { Workload } from './workloads.ts';

const old = resolve(process.argv[2], 'apps/datalog/src'), before = await import(old + '/index.ts') as typeof after, beforeMid = await import(old + '/mid.ts') as any;
const runs = 5, edges = 15, best = (xs: number[]) => Math.min(...xs), show = (xs: number[], digits = 1) => `${median(xs).toFixed(digits)} (${best(xs).toFixed(digits)})`;
console.log(`default strategy before: ${before.datalog.compiler('p(X) :- q(X).').get('strategy').name}, after: ${after.datalog.compiler('p(X) :- q(X).').get('strategy').name}. Medians, in brackets the best, in ms; ${runs} runs with ${edges} edges each`);
for (const [w, n] of [['path, linear', 400], ['path, linear', 1000], ['path, two recursive goals', 200], ['same generation', 400]] as [Workload, number][]) {
  const { facts, later } = graph(n, 2 * n, edges), text = facts(w) + rules[w], relation = answer(w), t: Record<string, number[]> = {}, sizes = new Set<number>(), add = (k: string, ms: number) => { (t[k] ??= []).push(ms); };
  const visited: Record<string, number[]> = {}, slow = n === 1000 ? 3 : runs;
  const oldProgram = before.datalog.compiler(text).get('program'), newProgram = after.datalog.compiler(text).get('program');
  const oldLowered = beforeMid.lower(oldProgram), newLowered = afterMid.lower(newProgram);
  const again = (k: number) => { const s = now(), more = later.slice(0, k + 1).map(e => `edge(${e}).`).join('\n'); beforeMid.evaluate(beforeMid.lower(before.datalog.compiler(more + text).get('program'))); return now() - s; };
  for (let k = 0; k < runs; k++) {
    if (k < slow) for (const [name, { datalog }, program] of k % 2 ? [['before', before, oldProgram], ['after', after, newProgram]] as const : [['after', after, newProgram], ['before', before, oldProgram]] as const) {
      let s = now(); const db = datalog.open(program); add('database first ' + name, now() - s);
      (visited['first ' + name] ??= []).push(db.report.components[0].visited);
      for (const e of later) { s = now(); db.apply(b => b.insert('edge', ...e)); add('database edge ' + name, now() - s); (visited['edge ' + name] ??= []).push(db.report.components[0].visited); }
      sizes.add(db.relation(relation).size);
    }
    const linear = () => {
      let s = now(); const db = afterMid.open(newLowered); add('Wasm open after', now() - s); add('Wasm first after', db.report.ms);
      for (const e of later) { s = now(); db.apply(b => b.insert('edge', ...e)); add('Wasm edge after', now() - s); }
      sizes.add(db.relation(relation).size);
    }, plain = () => { const s = now(), run = beforeMid.evaluate(oldLowered); add('Wasm open before', now() - s); add('Wasm first before', run.ms); add('Wasm edge before', again(k)); };
    if (k % 2) { plain(); linear(); } else { linear(); plain(); }
  }
  if (sizes.size > 1) throw Error('different sizes ' + [...sizes]);
  console.log(`\n${w}, ${n} nodes, ${2 * n} edges, ${[...sizes]} rows of ${relation} at the end`);
  for (const kind of ['database first', 'database edge', 'Wasm first', 'Wasm open', 'Wasm edge']) console.log(`  ${kind.padEnd(16)} before ${show(t[kind + ' before'], 2).padStart(18)}   after ${show(t[kind + ' after'], 2).padStart(18)}`);
  console.log(`  rows visited     first ${median(visited['first before'])} -> ${median(visited['first after'])}, one edge ${median(visited['edge before'])} -> ${median(visited['edge after'])}`);
}
