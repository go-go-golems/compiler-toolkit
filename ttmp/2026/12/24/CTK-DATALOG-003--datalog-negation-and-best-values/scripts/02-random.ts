// The prototype on random programs: the database beside the textbook's evaluator, linear memory beside the database, questions, updates.
// From the repository root: node --conditions=ctk-source <this file> [seed] [programs]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mid } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { Constants } from './prototype/constants.ts';
import { answersOf, withQuestion } from './prototype/demand.ts';
import { datalog } from './prototype/index.ts';
import type { Database, Row, Value } from './prototype/index.ts';
import { open, withMid } from './prototype/mid.ts';
import type { Lowered } from './prototype/mid.ts';
import { tupleKey } from './prototype/relation.ts';
import { INPUTS, random } from './random-programs.ts';
createRequire(import.meta.url)('../../../../../../logic/textbook/harness/load.js')(15);
const { Strata } = globalThis as any;

const [seed = 1, programs = 300] = process.argv.slice(2).map(Number), r = random(seed);
const sorted = (rows: Iterable<Row>) => [...rows].map(tupleKey).sort(), inputs = (s: any) => { for (const n in INPUTS) s.input(n, INPUTS[n].arity); };
type Edit = { name: string; row: readonly Value[] };
const done = { programs: 0, negated: 0, best: 0, refused: 0, 'refused here only': 0, endless: 0, 'endless without facts': 0, questions: 0, 'with answers': 0, 'refused batches': 0, 'too large first': 0, batches: 0, 'with removals': 0, rows: 0, derived: 0, 'relations with rows': 0, relations: 0, restarts: 0, 'groups run': 0, 'started again': 0, 'started again with rows': 0, matches: 0, 'and found the same rows': 0, improved: 0, 'only gained': 0, 'more matches in Mid': 0 };

function matches({ program, relations, constants }: Lowered) {
  const vm = instantiate({ ...program, ir: program.ir.clone() }), words = new Constants(constants), call = vm.call.bind(vm);
  const inserts = new Set(relations.map(r => program.module.exports.find(e => e.name === 'insert ' + r.name)!.index));
  let n = 0, version = 0;
  vm.call = (f, args) => { if (inserts.has(f)) n++; return call(f, args); };
  return (batch: readonly Edit[]) => {
    vm.invoke('begin', [version++ ? 0 : 1]);
    for (const { name, row } of batch) vm.invoke('insert ' + name, row.map(v => words.word(v)));
    n = 0;
    if (vm.invoke('update', [1 << 30])[0]) throw Error('paused');
    return n;
  };
}
/** The textbook's rows, with integers as here. */
function book(source: string, facts: readonly Edit[]) {
  const text = source.split('\n').filter(l => l.includes(':-')).join('\n').replaceAll('not ', '\\+ '), rows = facts.map(f => `${f.name}(${f.row.map(v => typeof v === 'bigint' && v < 0n ? `${v}` : String(v)).join(',')}).`).join('\n');
  const db = Strata.evaluate(Strata.program(rows + '\n' + text));
  return (name: string) => [...db.get(name) ?? []].map((row: any[]) => tupleKey(row.map(v => typeof v === 'number' ? BigInt(v) : v))).sort();
}
for (let i = 0; i < programs; i++) {
  const { source, constants, relations, negated, best } = r.program(i % 5 === 0), strategy = r.pick(Object.values(datalog.strategies));
  const g = withMid(datalog.compiler(source, inputs), { rows: 1024 }).set('strategy', strategy);
  let program;
  try { program = g.get('program'); } catch (error) {
    if (!/can still change|own negation/.test(String(error))) throw error;
    done.refused++;
    try { Strata.stratify(Strata.program(source.replaceAll('not ', '\\+ '))); done['refused here only']++; } catch {}
    continue;
  }
  let updated: Database;
  try { updated = datalog.open(program); } catch (error) { if (!/without end/.test(String(error))) throw Error(error + '\n' + source); done.endless++; continue; }
  const lowered = g.get('mid'), names = program.bound.predicates.map(p => p.name);
  const options = { engine: i % 4 ? 'wasm' : 'mid', plan: i % 2 ? mid.standard : undefined } as const;
  const linear = open(lowered, options), small = open(lowered.resized(4), { engine: 'mid' }), count = matches(lowered);
  const snapshots: { name: string; rows: string[]; of: { rows(): readonly Row[] } }[] = [];
  let all: Edit[] = program.bound.facts.map(f => ({ name: f.predicate.name, row: f.row })), before: Database | undefined;
  const rules = source.split('\n').filter(l => l.includes(':-')).join('\n');
  // Without its facts a program can be endless, if a negated goal has stopped it. Then there is nothing to insert them into.
  let empty: Database;
  try { empty = datalog.open(datalog.compiler(rules, inputs).set('strategy', strategy).get('program')); } catch (error) { if (!/without end/.test(String(error))) throw error; done['endless without facts']++; continue; }
  done.programs++; done.negated += negated; done.best += best;
  const rebuilt = empty.apply(b => { for (const { name, row } of all) b.insert(name, ...row); });
  const state = (db: { relation(name: string): { rows(): readonly Row[] }; changes(name: string): { added: readonly Row[]; removed: readonly Row[] } }) => names.map(n => [sorted(db.relation(n).rows()), sorted(db.changes(n).added), sorted(db.changes(n).removed)]);
  for (let k = 0; k < 5; k++) {
    const batch = k ? r.batch(constants) : all, what = `batch ${k} ${batch.map(e => e.name + tupleKey(e.row))}, ${strategy.name}, ${options.engine}\n${source}`;
    const edit = (b: { insert(name: string, ...row: Value[]): unknown }) => { for (const { name, row } of batch) b.insert(name, ...row); };
    if (k) {
      let why: unknown;
      const was = state(updated);
      const { version } = updated.report;
      try { updated.apply(edit); } catch (error) { if (!/without end/.test(String(error))) throw error; why = error; }
      if (why) {                                                     // then nobody takes the batch, and nothing has changed
        for (const db of [linear, small, rebuilt]) assert.throws(() => db.apply(edit), error => { if (/too large/.test(String(error))) done['too large first']++; return /without end|too large/.test(String(error)); }, what);
        for (const db of [updated, linear, small, rebuilt]) assert.deepEqual([state(db), db.report.version], [was, version], 'after a refused ' + what);
        done['refused batches']++;
        continue;
      }
    }
    if (k) { linear.apply(edit); small.apply(edit); rebuilt.apply(edit); all = [...all, ...batch]; done.batches++; }
    const n = count(batch), m = updated.report.components.reduce((n, c) => n + c.attempts, 0);
    if (k && before) for (const c of updated.report.components) if (c.mode === 'rebuild' && c.predicates.some(p => before!.relation(p).size)) done['started again with rows']++;
    if (k) done['groups run'] += updated.report.components.length; if (k) done['started again'] += updated.report.components.filter(c => c.mode === 'rebuild').length;
    done.matches += m; done.restarts += small.report.restarts;
    // The one case with more matches: a relation that started again has only gained rows. Its readers take all of it as new.
    const gained = updated.report.components.some(c => c.mode === 'rebuild' && c.predicates.some(p => { const { added, removed } = updated.changes(p); return added.length && !removed.length; }));
    if (gained) done['only gained']++;
    for (const c of updated.report.components) if (k) {
      const changes = c.predicates.map(p => updated.changes(p));
      if (c.mode === 'rebuild' && c.predicates.some(p => before!.relation(p).size) && changes.every(({ added, removed }) => !added.length && !removed.length)) done['and found the same rows']++;
      if (c.mode === 'insert' && changes.some(({ removed }) => removed.length)) done['improved']++;
    }
    if (n !== m) { done['more matches in Mid']++; assert.ok(n > m && gained, `${n} matches, not ${m}: ${what}`); }
    const fresh = datalog.open(datalog.compiler(rules, inputs).get('program')).apply(b => { for (const { name, row } of all) b.insert(name, ...row); });
    const reference = k % 4 ? undefined : book(source, all);
    for (const name of names) {
      const rows = sorted(fresh.relation(name).rows()), old = before ? sorted(before.relation(name).rows()) : [], was = new Set(old), is = new Set(rows);
      if (reference) assert.deepEqual(rows, reference(name), `${name} in the textbook, ${what}`);
      const added = rows.filter(x => !was.has(x)), removed = old.filter(x => !is.has(x));
      for (const [who, db] of [['database', updated], ['rebuilt', rebuilt], ['linear', linear], ['small', small]] as const) {
        assert.deepEqual(sorted(db.relation(name).rows()), rows, `${name} in ${who} after ${what}`);
        assert.equal(db.relation(name).size, rows.length, `size of ${name} in ${who} after ${what}`);
        if (k) assert.deepEqual([sorted(db.changes(name).added), sorted(db.changes(name).removed)], [added, removed], `changes of ${name} in ${who} by ${what}`);
      }
      assert.equal(updated.report.rows, fresh.report.rows, 'rows in the report after ' + what);
      for (const db of [linear, small]) snapshots.push({ name, rows, of: db.relation(name) });
      done.rows += rows.length;
      if (!(name in INPUTS)) { done.derived += rows.length; done.relations++; if (rows.length) done['relations with rows']++; }
    }
    before = fresh;
  }
  for (const { name, rows, of } of snapshots) assert.deepEqual(sorted(of.rows()), rows, `an old snapshot of ${name}\n${source}`);
  // questions
  for (const name of r.list(2, () => r.pick(names.filter(n => !(n in INPUTS))))) {
    const { arity, number } = relations[name], question = { name, args: r.list(arity, () => r.next() < .6 ? r.pick(constants) as Value : null) };
    if (number) question.args[arity - 1] = r.next() < .3 ? BigInt(r.int(5)) : null;
    const fits = (row: Row) => row.every((x, k) => question.args[k] === null || question.args[k] === x), asked = withMid(withQuestion(datalog.compiler(source, inputs), question), { rows: 1024 });
    const want = sorted(before!.relation(name).rows().filter(fits)), later = all.slice(program.bound.facts.length);
    for (const db of [datalog.open(asked.get('program')), open(asked.get('mid'), { engine: 'mid' })]) {
      db.apply(b => { for (const { name, row } of later) b.insert(name, ...row); });
      assert.deepEqual(sorted(db.relation(answersOf(question)).rows().filter(fits)), want, `question ${name}(${question.args.map(a => a ?? '?')})\n${source}`);
    }
    done.questions++; if (want.length) done['with answers']++;
  }
  // removals, in the database
  for (let k = 0; k < 3; k++) {
    const out = all.filter(() => r.next() < .15), add = r.next() < .5 ? r.batch(constants) : [], gone = new Set(out.map(e => e.name + tupleKey(e.row)));
    const before_ = all;
    all = [...all.filter(e => !gone.has(e.name + tupleKey(e.row))), ...add];
    const was = state(updated);
    try { updated.apply(b => { for (const { name, row } of out) b.remove(name, ...row); for (const { name, row } of add) b.insert(name, ...row); }); }
    catch (error) {
      if (!/without end/.test(String(error))) throw error;
      assert.deepEqual(state(updated), was, 'after a refused removal\n' + source);
      all = before_; done['refused batches']++;
      continue;
    }
    const fresh = datalog.open(datalog.compiler(rules, inputs).get('program')).apply(b => { for (const { name, row } of all) b.insert(name, ...row); });
    for (const name of names) {
      const rows = sorted(fresh.relation(name).rows()), old = sorted(before!.relation(name).rows()), was = new Set(old), is = new Set(rows);
      assert.deepEqual(sorted(updated.relation(name).rows()), rows, `${name} after a removal\n${source}`);
      assert.deepEqual([sorted(updated.changes(name).added), sorted(updated.changes(name).removed)], [rows.filter(x => !was.has(x)), old.filter(x => !is.has(x))], `changes of ${name} by a removal\n${source}`);
    }
    assert.equal(updated.report.rows, fresh.report.rows);
    before = fresh; done['with removals']++;
  }
}
console.log(`seed ${seed}:`, done);
