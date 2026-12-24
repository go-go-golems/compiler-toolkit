// Random programs and batches: a database in linear memory beside new databases, and beside one that src/incremental.ts updates.
import assert from 'node:assert/strict';
import { mid } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { Constants } from '../src/constants.ts';
import { datalog } from '../src/index.ts';
import type { Database, Row, Value } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import type { Lowered } from '../src/mid.ts';
import { tupleKey } from '../src/relation.ts';
import { random } from './random.ts';

export const sorted = (rows: readonly Row[]) => rows.map(tupleKey).sort();
type Edit = { name: string; row: readonly Value[] };

/** The module by itself on the interpreter. Each batch returns its number of matches: how often a rule called an `insert`. */
export function matches({ program, relations, constants }: Lowered) {
  const vm = instantiate(program), words = new Constants(constants), call = vm.call.bind(vm);
  const inserts = new Set(relations.map(r => program.module.exports.find(e => e.name === 'insert ' + r.name)!.index));
  let n = 0;
  vm.call = (f, args) => { if (inserts.has(f)) n++; return call(f, args); };
  return (batch: readonly Edit[]) => {
    vm.invoke('begin', []);
    for (const { name, row } of batch) vm.invoke('insert ' + name, row.map(v => words.word(v)));
    n = 0;
    vm.invoke('update', []);
    return n;
  };
}
const attempts = (db: Database) => db.report.components.reduce((n, c) => n + c.attempts, 0);

export function compare(seed: number, programs: number) {
  const r = random(seed), done = { programs, batches: 0, added: 0, matches: 0, restarts: 0 };
  for (let i = 0; i < programs; i++) {
    const { source, constants } = r.program(), strategy = r.pick(Object.values(datalog.strategies));
    const g = withMid(datalog.compiler(source, s => s.input('e', 2).input('f', 1).input('g', 3)), { rows: 1024 }).set('strategy', strategy);
    const program = g.get('program'), lowered = g.get('mid'), names = program.bound.predicates.map(p => p.name);
    const options = { engine: i % 4 ? 'wasm' : 'mid', plan: i % 2 ? mid.standard : undefined } as const;
    // `small` builds a module for each growth, which is cheap on the interpreter.
    const updated = datalog.open(program), linear = open(lowered, options), small = open(lowered.resized(4), i % 6 ? { engine: 'mid' } : options), count = matches(lowered);
    const all: Edit[] = [];
    let before = datalog.open(program);
    for (let k = 0; k < 5; k++) {                                    // batch 0 has the facts of the program
      const batch = k ? r.batch(constants) : program.bound.facts.map(f => ({ name: f.predicate.name, row: f.row }));
      const edit = (b: { insert(name: string, ...row: Value[]): unknown }) => { for (const { name, row } of batch) b.insert(name, ...row); };
      const what = `batch ${k} ${batch.map(e => e.name + tupleKey(e.row))}, ${strategy.name}, ${options.engine}\n${source}`;
      if (k) { updated.apply(edit); linear.apply(edit); small.apply(edit); all.push(...batch); done.batches++; }
      const fresh = datalog.open(program).apply(b => { for (const { name, row } of all) b.insert(name, ...row); });
      const n = count(batch);
      assert.equal(n, attempts(updated), 'matches of ' + what);
      done.matches += n;
      done.restarts += small.report.restarts;
      for (const name of names) {
        const rows = sorted(fresh.relation(name).rows()), old = new Set(k ? sorted(before.relation(name).rows()) : []);
        assert.deepEqual(sorted(linear.relation(name).rows()), rows, `${name} after ${what}`);
        assert.deepEqual(sorted(linear.changes(name).added), rows.filter(x => !old.has(x)), `added to ${name} by ${what}`);
        assert.deepEqual(small.relation(name).rows(), linear.relation(name).rows(), `${name} has another order after ${what}`);
        assert.deepEqual(small.changes(name), linear.changes(name));
        if (k) done.added += linear.changes(name).added.length;
      }
      before = fresh;
    }
  }
  return done;
}
