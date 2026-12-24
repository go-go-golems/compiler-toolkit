// D2: the prototype against new databases. Random programs, random batches with new constants, every strategy; the
// optimizer, the engine and the room vary. From the repository root: node --conditions=ctk-source <this file> [seed] [programs]
import assert from 'node:assert/strict';
import { datalog } from '@go-go-golems/ctk-datalog';
import { mid } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { random } from '../../../../../../apps/datalog/test/random.ts';
import { tupleKey } from '../../../../../../apps/datalog/src/relation.ts';
import { lower } from './prototype.ts';
import { LinearDatabase } from './prototype-open.ts';
import type { Fact } from './prototype-open.ts';
import { strategies } from './workloads.ts';

const r = random(Number(process.argv[2] ?? 21)), programs = Number(process.argv[3] ?? 250), keys = (rows: Iterable<readonly any[]>) => new Set([...rows].map(tupleKey));
let batches = 0, added = 0, growths = 0, inBatches = 0, matches = 0;
/** The module on the interpreter, counting the matches of its rules: the calls of `insert r` that `update` makes. */
function counted(lowered: ReturnType<typeof lower>) {
  const vm = instantiate({ ...lowered.program, ir: lowered.program.ir.clone() }), call = vm.call.bind(vm), inserts = new Set(lowered.tables.map(t => t.insert));
  let n = 0;
  vm.call = (f, args) => { if (inserts.has(f)) n++; return call(f, args); };
  return (facts: readonly { name: string; row: number[] }[]) => {
    vm.invoke('begin', []);
    for (const { name, row } of facts) vm.invoke('insert ' + name, row);
    n = 0; vm.invoke('update', []);
    return n;
  };
}
for (let i = 0; i < programs; i++) {
  const { source, arity, constants } = r.program(), names = Object.keys(arity).filter(n => new RegExp(`\\b${n}\\(`).test(source));
  const program = datalog.compiler(source).set('strategy', r.pick([...Object.values(strategies), datalog.strategies.source])).get('program');
  const options = { engine: i % 5 ? 'wasm' : 'mid', plan: i % 2 ? mid.standard : undefined };
  const small = new LinearDatabase(lower(program, { rows: 4, link: r.pick(['insert', 'before', 'advance']) }), options), roomy = new LinearDatabase(lower(program, { rows: 4096 }), options);
  growths += small.log.length;
  let facts: Fact[] = [], before = datalog.open(program);
  const lowered = lower(program, { rows: 1024 }), count = counted(lowered), db = datalog.open(program), attempts = () => db.report.components.reduce((n, c) => n + c.attempts, 0);
  assert.equal(count(lowered.facts), attempts(), 'matches of the first evaluation\n' + source);
  for (let k = 0; k < 4; k++) {
    const batch = r.list(1 + r.int(4), () => { const n = r.pick(['e', 'f', 'g']); return [n, ...r.list(arity[n], () => r.pick([...constants, 'new' + r.int(3)]))] as Fact; }).filter(([n]) => names.includes(n)), known = small.log.length;
    small.insert(...batch); roomy.insert(...batch); batches++;
    inBatches += small.log.length - known;
    facts = [...facts, ...batch];
    db.apply(b => { for (const [n, ...row] of batch) b.insert(n, ...row); });
    const n = count(batch.map(([name, ...row]) => ({ name, row: row.map(lowered.number) })));
    assert.equal(n, attempts(), `matches of batch ${k}\n${source}\n${JSON.stringify(batch)}`);
    matches += n;
    const after = datalog.open(program).apply(b => { for (const [n, ...row] of facts) b.insert(n, ...row); });
    for (const n of names) {
      const old = keys(before.relation(n).rows()), now = keys(after.relation(n).rows()), what = `${n}, batch ${k}\n${source}\n${JSON.stringify(batch)}`;
      assert.deepEqual([...keys(small.rows(n))].sort(), [...now].sort(), what);
      assert.deepEqual([...keys(small.added(n))].sort(), [...now].filter(x => !old.has(x)).sort(), 'added to ' + what);
      assert.deepEqual(small.rows(n), roomy.rows(n), 'the order of the rows of ' + what);
      assert.deepEqual(small.added(n), roomy.added(n), what);
      added += small.added(n).length;
    }
    before = after;
  }
}
console.log(`${programs} programs, ${batches} batches, ${added} added rows: rows and additions of new databases, and the ${matches} matches of an updated one; ${growths} growths at first and ${inBatches} inside batches: rows in the same order as with room from the start`);
