// Do the heights get worse in a database that lives long? Each batch takes one edge out and puts another one in, so the
// graph keeps its size. After each part, the same removals are also made in a new database with the same edges.
// From the repository root: node --conditions=ctk-source <this file> [batches in one part]
import { datalog } from './prototype/index.ts';
import type { Database } from './prototype/index.ts';
import { tune } from './prototype/execute.ts';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
import { RULES, edges, facts, mean, median, ms, time } from './graphs.ts';
import type { Edge } from './graphs.ts';

const part = Number(process.argv[2] ?? 500);
for (const [name, nodes, count] of [['linear', 200, 400], ['pairs', 80, 160]] as const) for (const heights of ['match', 'clock'] as const) {
  tune.heights = heights;
  const pool = edges(nodes, count * 40, 3), next = numbers(9);
  const live = pool.slice(0, count), spare = pool.slice(count), make = (list: readonly Edge[]) => datalog.open(datalog.compiler(facts(list) + RULES[name]).get('program'), { repair: Infinity });
  const db = make(live), work = (db: Database) => { const [c] = db.report.components; return [c?.followed ?? 0, c?.out ?? 0, c?.back ?? 0]; };
  console.log(`${name}, ${nodes} nodes, ${count} edges, heights by ${heights}: means of ${part} batches`);
  for (let p = 0; p < 5; p++) {
    const times: number[] = [], sum = [0, 0, 0], other = [0, 0, 0];
    let fresh = 0;
    for (let k = 0; k < part; k++) {
      const i = Math.floor(next() * live.length), out = live[i], j = Math.floor(next() * spare.length);
      if (k % Math.ceil(part / 25) === 0) { const twin = make(live); twin.apply(b => b.remove('edge', ...out)); work(twin).forEach((x, i) => other[i] += x); fresh++; }
      live[i] = spare[j]; spare[j] = out;
      times.push(time(() => db.apply(b => b.remove('edge', ...out)))); work(db).forEach((x, i) => sum[i] += x);
      db.apply(b => b.insert('edge', ...live[i]));
    }
    const say = (s: number[], n: number) => `followed ${(s[0] / n).toFixed(0)}, out ${(s[1] / n).toFixed(0)}, back ${(s[2] / n).toFixed(0)}`;
    console.log(`  after ${String((p + 1) * part).padStart(5)}: ${say(sum, part)} | in a new database (${fresh} samples): ${say(other, fresh)} | mean ${ms(mean(times))} ms, median ${ms(median(times))}`);
  }
}
