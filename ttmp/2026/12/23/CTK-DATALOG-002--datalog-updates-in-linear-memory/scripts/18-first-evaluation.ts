// The first evaluation in the database with the old and the new default order, in turns.
// From the repository root: node --conditions=ctk-source <this file> [runs]
import { datalog } from '@go-go-golems/ctk-datalog';
import { graph, median, now, rules } from './workloads.ts';

const runs = Number(process.argv[2] ?? 5);
for (const [name, nodes] of [['path, two recursive goals', 200], ['same generation', 400], ['path, linear', 400]] as const) {
  const text = graph(nodes, 2 * nodes, 1).facts(name) + rules[name];
  const cases = (['indexed', 'delta'] as const).map(s => ({ s, program: datalog.compiler(text).set('strategy', datalog.strategies[s]).get('program'), ms: [] as number[], visited: 0 }));
  for (let k = 0; k < runs; k++) for (const c of cases) {
    const t = now(), db = datalog.open(c.program);
    c.ms.push(now() - t);
    c.visited = db.report.components.reduce((n, x) => n + x.visited, 0);
  }
  for (const { s, ms, visited } of cases) console.log(`${name}, ${nodes} nodes`.padEnd(38), s.padEnd(8), `median ${median(ms).toFixed(0)} ms (${ms.map(x => x.toFixed(0)).join(' ')}), ${visited} rows visited`);
}
