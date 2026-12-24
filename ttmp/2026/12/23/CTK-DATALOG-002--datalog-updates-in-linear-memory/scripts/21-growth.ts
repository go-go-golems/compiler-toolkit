// What a growth in the middle of a batch costs, in the finished code: the same batch of 60 edges with room and without.
// From the repository root: node --conditions=ctk-source <this file> [runs]
import { datalog } from '@go-go-golems/ctk-datalog';
import { lower, open } from '@go-go-golems/ctk-datalog/mid';
import { graph, median, now, rules } from './workloads.ts';

const runs = Number(process.argv[2] ?? 9), all = graph(874, 1748, 60), program = datalog.compiler(all.facts('path, linear') + rules['path, linear']).get('program');
const cases = [2 ** 19, 2 ** 20].map(path => ({ path, lowered: lower(program, { rows: { path } }), ms: [] as number[], line: '' }));
const orders: string[] = [];
for (let k = 0; k < runs; k++) for (const c of k % 2 ? cases : [...cases].reverse()) {
  const db = open(c.lowered), before = db.relation('path').size, t = now();
  db.apply(b => { for (const e of all.later) b.insert('edge', ...e); });
  c.ms.push(now() - t);
  const { rows, added, room } = db.report.relations[1];
  c.line = `${before} -> ${rows} paths, ${added} added, ${db.report.restarts} restarts, room ${room} at the end`;
  if (k === 0) orders.push(JSON.stringify(db.relation('path').rows()));
}
for (const { path, ms, line } of cases) console.log(`room for ${path} paths: ${line}; median ${median(ms).toFixed(1)} ms, from ${Math.min(...ms).toFixed(1)} to ${Math.max(...ms).toFixed(1)}`);
console.log('the same rows in the same order:', orders[0] === orders[1]);
