// D1: what each strategy costs in the database, for the first evaluation and for one inserted edge.
// From the repository root: node --conditions=ctk-source <this file> [nodes]
// "visited" are the rows that the loops looked at (db.report.components). It does not depend on the machine.
import { datalog } from '@go-go-golems/ctk-datalog';
import { answer, graph, median, now, rules, strategies } from './workloads.ts';
import type { Workload } from './workloads.ts';

const nodes = Number(process.argv[2] ?? 400), inserts = 15;
for (const w of Object.keys(rules) as Workload[]) {
  const n = w === 'path, two recursive goals' ? nodes / 2 : nodes, { facts, later } = graph(n, 2 * n, inserts), sizes = new Set<string>();
  console.log(`\n${w}: ${n} nodes, ${2 * n} edges`);
  console.log(`${'strategy'.padEnd(28)}${'first: visited'.padStart(15)}${'ms'.padStart(8)}${'insert: visited'.padStart(17)}${'most'.padStart(9)}${'ms'.padStart(8)}`);
  for (const [name, strategy] of Object.entries(strategies)) {
    const program = datalog.compiler(facts(w) + rules[w]).set('strategy', strategy).get('program');
    let t = now();
    const db = datalog.open(program), first = now() - t, visited = () => db.report.components.reduce((n, c) => n + c.visited, 0), initial = visited();
    const times: number[] = [], rows: number[] = [], before = db.relation(answer(w)).size;
    for (const e of later) {
      t = now();
      db.apply(b => b.insert('edge', ...e));
      times.push(now() - t);
      rows.push(visited());
    }
    sizes.add(before + ' ' + db.relation(answer(w)).size);
    console.log(`${name.padEnd(28)}${String(initial).padStart(15)}${first.toFixed(0).padStart(8)}${String(median(rows)).padStart(17)}${String(Math.max(...rows)).padStart(9)}${median(times).toFixed(2).padStart(8)}`);
  }
  if (sizes.size > 1) throw Error('different sizes: ' + [...sizes].join(' | '));
  console.log(`rows of ${answer(w)} before and after the ${inserts} edges: ${[...sizes][0]}`);
}
