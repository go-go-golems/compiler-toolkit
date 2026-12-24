// One edge less in a random graph: by height, with each kind of height, and by starting again.
// From the repository root: node --conditions=ctk-source <this file> [large]
import { datalog } from './prototype/index.ts';
import { tune } from './prototype/execute.ts';
import { RULES, edges, facts, mean, median, ms, time } from './graphs.ts';

const large = process.argv[2] === 'large';
for (const [name, nodes, count, removals] of large ? [['linear', 1000, 2000, 12]] as const : [['linear', 400, 800, 20], ['pairs', 150, 300, 20], ['both', 200, 400, 20]] as const) {
  const list = edges(nodes, count), source = facts(list) + RULES[name], relation = name === 'both' ? 'odd' : 'path';
  console.log(`${name}, ${nodes} nodes, ${count} edges, ${removals} removals one after another`);
  let sizes = '';
  for (const [heights, first, repair] of [['match', 'position', Infinity], ['match', 'rounds', Infinity], ['clock', 'position', Infinity], ['clock', 'rounds', Infinity], ['clock', 'position', 1e9], ['clock', 'position', 0]] as const) {
    tune.heights = heights; tune.first = first; tune.blind = repair === 1e9;
    const db = datalog.open(datalog.compiler(source).get('program'), { repair }), times: number[] = [], sum = { followed: 0, searches: 0, searched: 0, out: 0, back: 0, attempts: 0, visited: 0 };
    for (let k = 0; k < removals; k++) {
      times.push(time(() => db.apply(b => b.remove('edge', ...list[k * 7]))));
      for (const c of db.report.components) for (const x of Object.keys(sum) as (keyof typeof sum)[]) sum[x] += c[x] ?? 0;
    }
    const size = db.report.rows + ' rows'; if (sizes && sizes !== size) throw Error(`${size}, not ${sizes}`); sizes = size;
    console.log(`  ${(tune.blind ? 'no heights: take all out' : repair ? `${heights}, first by ${first}` : 'starting again').padEnd(26)} first ${ms(times[0]).padStart(6)} ms, others mean ${ms(mean(times.slice(1))).padStart(6)} median ${ms(median(times.slice(1))).padStart(6)} max ${ms(Math.max(...times.slice(1))).padStart(6)} | per removal: ${Object.entries(sum).map(([n, x]) => `${n} ${(x / removals).toFixed(0)}`).join(', ')}`);
  }
}
