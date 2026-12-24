// D2: 30 single insertions (the ticket's "done when"), the optimizer's worth, and what a full relation costs.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from '@go-go-golems/ctk-datalog';
import { mid } from '@go-go-golems/ctk-mid';
import { lower, start } from './prototype.ts';
import { LinearDatabase } from './prototype-open.ts';
import { answer, graph, median, now, rules, strategies } from './workloads.ts';

const { facts, later } = graph(1000, 2000, 30), w = 'path, linear';
const program = datalog.compiler(facts(w) + rules[w]).set('strategy', strategies['both, input on a tie']).get('program');
const roomy = lower(program), plans = { 'mid.standard': mid.standard, 'no optimizer': undefined };
const first: Record<string, number[]> = {}, thirty: Record<string, number[]> = {}, open: Record<string, number[]> = {};
let reference!: LinearDatabase;
for (let k = 0; k < 9; k++) for (const [name, plan] of Object.entries(plans)) {
  let t = now(); const db = new LinearDatabase(roomy, { plan }); (open[name] ??= []).push(now() - t); (first[name] ??= []).push(db.ms);
  t = now(); for (const e of later) db.insert(['edge', ...e]); (thirty[name] ??= []).push(now() - t);
  reference = db;
}
for (const name of Object.keys(plans)) console.log(`${name}: open ${median(open[name]).toFixed(1)} ms, of it the first evaluation ${median(first[name]).toFixed(1)} ms; 30 single insertions together ${median(thirty[name]).toFixed(2)} ms (medians of 9)`);
console.log(`paths: ${reference.size('path')}`);

// One batch with all 30 edges, in a database that is full at that moment, beside one that has room.
const lines = (db: LinearDatabase) => db.log.map(x => '   ' + x).join('\n');
const text = lower(program, { rows: { edge: 4096, path: 1 << 14 } });
let t = now(); const small = new LinearDatabase(text, { plan: mid.standard });
console.log(`\nopen with room for ${1 << 14} paths: ${(now() - t).toFixed(1)} ms\n${lines(small)}`);
for (const [what, db] of [['full after the first evaluation', small], ['with room', new LinearDatabase(roomy, { plan: mid.standard })]] as const) {
  const known = db.log.length; let grew = 0;
  const times = later.map(e => { const t = now(); db.insert(['edge', ...e]); return now() - t; });
  grew = db.log.length - known;
  console.log(`${what}: 30 insertions, slowest ${Math.max(...times).toFixed(2)} ms, ${grew} growths, ${db.size('path')} paths`);
}
if (small.rows('path').join(' ') !== reference.rows('path').join(' ')) throw Error('another order of rows');
console.log('the rows are the same, in the same order');

// The guide's way: load the input rows again and evaluate everything. The design's way: keep all rows of the last version,
// either row by row from JavaScript, or as one copy of bytes and a loop in the module (`restore`).
for (const w of ['path, linear', 'same generation'] as const) {
  const { facts } = graph(1000, 2000, 0), program = datalog.compiler(facts(w) + rules[w]).set('strategy', strategies['both, input on a tie']).get('program'), relation = answer(w);
  const lowered = lower(program, { rows: 1 << 21 }), again: number[] = [], calls: number[] = [], restore: number[] = [];
  let rows = 0;
  for (let k = 0; k < 9; k++) {
    const [a, b, c] = [start(lowered), start(lowered), start(lowered)], sizes = (x: typeof a) => lowered.names.map(name => x.call('size of ' + name));
    let t = now();
    for (const { name, row } of lowered.facts) a.call('insert ' + name, ...row);
    a.call('update'); again.push(now() - t);
    const from = a.memory(), n = sizes(a);
    t = now();
    for (const { id, rows } of lowered.tables) for (let r = 0; r < n[id]; r++) b.call('insert ' + lowered.names[id], from.getInt32(rows + 8 * r, true), from.getInt32(rows + 8 * r + 4, true));
    calls.push(now() - t);
    t = now();
    for (const { id, rows } of lowered.tables) {
      new Uint8Array(c.memory().buffer, rows, 8 * n[id]).set(new Uint8Array(from.buffer, rows, 8 * n[id]));
      c.call('restore ' + lowered.names[id], n[id]);
    }
    restore.push(now() - t);
    rows = c.call('size of ' + relation);
    for (const x of [b, c]) if (String(sizes(x)) !== String(n)) throw Error('sizes');
  }
  console.log(`${w}, ${rows} rows of ${relation}: evaluate again ${median(again).toFixed(1)} ms, insert each row ${median(calls).toFixed(1)} ms, copy and restore ${median(restore).toFixed(1)} ms (medians of 9)`);
}
// A growth in the middle of a batch, beside the same batch with room.
{
  const { facts, later } = graph(874, 1748, 60), w = 'path, linear', program = datalog.compiler(facts(w) + rules[w]).set('strategy', strategies['both, input on a tie']).get('program');
  for (const room of [1 << 19, 1 << 20]) {
    const db = new LinearDatabase(lower(program, { rows: { edge: 4096, path: room } }), { plan: mid.standard }), before = db.size('path'), t = now();
    db.insert(...later.map(e => ['edge', ...e] as const));
    const ms = now() - t;
    console.log(`one batch of 60 edges, room for ${room} paths: ${before} -> ${db.size('path')} paths, ${db.added('path').length} added, ${ms.toFixed(1)} ms${db.log.map(x => '\n   ' + x).join('')}`);
  }
}
