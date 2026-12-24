// D1 in Mid: the same strategies with the prototype, as optimized Wasm. The first evaluation, and one inserted edge.
// From the repository root: node --conditions=ctk-source <this file> [nodes]
import { datalog } from '@go-go-golems/ctk-datalog';
import { lower, start } from './prototype.ts';
import { answer, graph, median, now, rules, strategies } from './workloads.ts';
import type { Workload } from './workloads.ts';

const nodes = Number(process.argv[2] ?? 400), inserts = 15;
for (const w of Object.keys(rules) as Workload[]) {
  const n = w === 'path, two recursive goals' ? nodes / 2 : nodes, { facts, later } = graph(n, 2 * n, inserts), sizes = new Set<number>();
  console.log(`\n${w}: ${n} nodes, ${2 * n} edges`);
  console.log(`${'strategy'.padEnd(28)}${'first ms'.padStart(10)}${'insert ms'.padStart(11)}${'most'.padStart(8)}${'MB'.padStart(6)}  indexes`);
  const programs = Object.entries(strategies).map(([name, s]) => ({ name, lowered: lower(datalog.compiler(facts(w) + rules[w]).set('strategy', s).get('program')), first: [] as number[], each: [] as number[] }));
  for (let k = 0; k < 5; k++) for (const p of programs) {                       // alternately, in one process
    const { call } = start(p.lowered);
    let t = now();
    for (const { name, row } of p.lowered.facts) call('insert ' + name, ...row);
    call('update');
    p.first.push(now() - t);
    later.forEach((e, i) => {
      const row = e.map(p.lowered.number);
      t = now();
      call('begin');
      call('insert edge', ...row);
      call('update');
      p.each[k * inserts + i] = now() - t;
    });
    sizes.add(call('size of ' + answer(w)));
  }
  for (const { name, lowered, first, each } of programs)
    console.log(`${name.padEnd(28)}${median(first).toFixed(1).padStart(10)}${median(each).toFixed(3).padStart(11)}${Math.max(...later.map((_, i) => median([0, 1, 2, 3, 4].map(k => each[k * inserts + i])))).toFixed(2).padStart(8)}${(lowered.bytes / 2 ** 20).toFixed(0).padStart(6)}  ${lowered.tables.map(t => `${lowered.names[t.id]}{${[...t.indexes.keys()].join(' ')}}`).join(' ')}`);
  if (sizes.size > 1) throw Error('different sizes');
}
