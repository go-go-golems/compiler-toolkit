// Updates that improve every distance, again and again: how do the dead rows change the time of a later update?
// `one edge` is an edge from a node with many dead rows, which finds the distance of that node on an index chain.
// `scan` is a rule that reads all distances for each new row of `ask`.
// From the repository root: node --conditions=ctk-source <this file>
import { mid } from '@go-go-golems/ctk-mid';
import { datalog } from './prototype/index.ts';
import { open, withMid } from './prototype/mid.ts';

const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[xs.length >> 1], us = (x: number) => (1000 * x).toFixed(1).padStart(8);
const nodes = 1000, spokes = Array.from({ length: nodes }, (_, k) => `edge(hub,n${k},10).`).join(' ');
const rules = ' source(top,0). dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).', reader = ' far(Q, X) :- ask(Q), dist(X, C), mark(X, C).';
const make = (text: string) => open(withMid(datalog.compiler(spokes + text, s => s.input('ask', 1).input('mark', 2)), { rows: 2 ** 21 }).get('mid'), { plan: mid.standard });
const dead = (db: { report: any }) => db.report.relations.find((r: any) => r.name === 'dist').dead;
for (const spare of [Infinity, 2 ** 16]) {
  // The reader has a database of its own, because it starts again whenever a distance changes.
  const db = make(rules), reading = make(rules + reader), both = [db, reading];
  let weight = 10000n, serial = 0, batches = 0, most = 0, renewed: number[] = [];
  for (const d of both) { d.spare = spare; d.apply(b => b.insert('edge', 'top', 'hub', weight)); }
  const improve = () => {
    --weight;
    const before = dead(db), t = performance.now();
    db.apply(b => b.insert('edge', 'top', 'hub', weight));
    if (dead(db) < before) renewed.push(performance.now() - t);
    reading.apply(b => b.insert('edge', 'top', 'hub', weight));
    most = Math.max(most, dead(db));
    return db.report.ms;
  };
  const probe = () => { db.apply(b => b.insert('edge', 'n5', `m${serial++}`, 1n)); return db.report.ms; };
  const scan = () => { reading.apply(b => b.insert('ask', `q${serial++}`)); return reading.report.ms; };
  console.log(`${spare === Infinity ? 'dead rows stay until the relation is full' : `more than ${spare} dead rows, and more than the valid ones, are left behind`}\n batches  dead rows   improve all     one edge         scan   (medians, microseconds in generated code)`);
  for (const target of [0, 1, 3, 10, 30, 100, 300, 1000]) {
    const times: number[] = [];
    while (batches < target) { times.push(improve()); batches++; }
    console.log(`${String(target).padStart(8)} ${String(dead(db)).padStart(10)}      ${times.length ? us(median(times)) : '       -'}     ${us(median(Array.from({ length: 21 }, probe)))}     ${us(median(Array.from({ length: 21 }, scan)))}`);
  }
  if (renewed.length) console.log(`  ${renewed.length} new instances; a batch with one takes ${median(renewed).toFixed(1)} ms with everything; at most ${most} dead rows`);
}
