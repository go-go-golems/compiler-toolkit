// The condition of D2: 30 single insertions into a graph with 1,000 nodes and 2,000 edges take less than 10 ms together.
// From the repository root: node --conditions=ctk-source <this file> [runs]
import { datalog } from '@go-go-golems/ctk-datalog';
import { open, withMid } from '@go-go-golems/ctk-datalog/mid';
import { graph, median, now, rules } from './workloads.ts';

const { facts, later } = graph(1000, 2000, 30), lowered = withMid(datalog.compiler(facts('path, linear') + rules['path, linear'])).get('mid');
const all: number[] = [], derive: number[] = [], runs = Number(process.argv[2] ?? 15);
for (let k = 0; k < runs; k++) {
  const db = open(lowered); let generated = 0;
  const t = now(); for (const e of later) { db.apply(b => b.insert('edge', ...e)); generated += db.report.ms; }
  all.push(now() - t); derive.push(generated);
  if (db.relation('path').size !== 699019) throw Error('paths: ' + db.relation('path').size);
}
const show = (xs: number[]) => `median ${median(xs).toFixed(2)}, from ${Math.min(...xs).toFixed(2)} to ${Math.max(...xs).toFixed(2)} ms`;
console.log(`30 insertions, ${runs} runs: ${show(all)}; of it in generated code ${show(derive)}; ${all.filter(x => x < 10).length} of ${runs} below 10 ms`);
