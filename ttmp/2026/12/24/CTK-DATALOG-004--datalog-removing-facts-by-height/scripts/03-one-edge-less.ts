// One edge less in a random graph: by repair, and by starting again. Commit 21afe66 also compared other kinds of heights
// and a repair without heights (../sources/03-uu-variants-of-heights.md).
// From the repository root: node --conditions=ctk-source <this file> [large]
import { datalog } from './prototype/index.ts';
import { RULES, edges, facts, mean, median, ms, time } from './graphs.ts';

const large = process.argv[2] === 'large';
for (const [name, nodes, count, removals] of large ? [['linear', 1000, 2000, 12]] as const : [['linear', 400, 800, 20], ['pairs', 150, 300, 20], ['both', 200, 400, 20]] as const) {
  const list = edges(nodes, count), source = facts(list) + RULES[name], relation = name === 'both' ? 'odd' : 'path';
  console.log(`${name}, ${nodes} nodes, ${count} edges, ${removals} removals one after another`);
  let sizes = '';
  for (const repair of [undefined, Infinity, 0]) {
    const db = datalog.open(datalog.compiler(source).get('program'), { repair }), times: number[] = [], sum = { matches: 0, searches: 0, searched: 0, out: 0, back: 0, attempts: 0, visited: 0 };
    let gave = 0;
    for (let k = 0; k < removals; k++) {
      times.push(time(() => db.apply(b => b.remove('edge', ...list[k * 7]))));
      for (const c of db.report.components) {
        for (const x of Object.keys(sum) as (keyof typeof sum)[]) sum[x] += { ...c, ...c.repair }[x] ?? 0;
        if (c.mode === 'rebuild' && c.repair) gave++;
      }
    }
    const size = db.report.rows + ' rows'; if (sizes && sizes !== size) throw Error(`${size}, not ${sizes}`); sizes = size;
    console.log(`  ${(repair === 0 ? 'starting again' : repair ? 'repair, no limit' : `repair, ${gave} given up`).padEnd(26)} first ${ms(times[0]).padStart(6)} ms, others mean ${ms(mean(times.slice(1))).padStart(6)} median ${ms(median(times.slice(1))).padStart(6)} max ${ms(Math.max(...times.slice(1))).padStart(6)} | per removal: ${Object.entries(sum).map(([n, x]) => `${n} ${(x / removals).toFixed(0)}`).join(', ')}`);
  }
}
