// Random programs and batches: databases that are updated beside new ones, and beside the textbook's evaluator. Linear
// memory beside both.
import assert from 'node:assert/strict';
import { mid } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { Constants } from '../src/constants.ts';
import { answersOf, withQuestion } from '../src/demand.ts';
import { datalog } from '../src/index.ts';
import type { Batch, Changes, Database, Snapshot, Value } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import type { LinearDatabase, Lowered } from '../src/mid.ts';
import { tupleKey } from '../src/relation.ts';
import { limits, remembered, rememberedInMemory } from './heights.ts';
import { INPUTS, inputs, print, random } from './random.ts';
import type { Edit, Features } from './random.ts';
import { reference, refuses, sorted } from './reference.ts';

export { sorted } from './reference.ts';

/** The module by itself on the interpreter. Each batch returns its number of matches: how often a rule called an `insert` or a `tally`. */
export function matches({ program, constants }: Lowered) {
  const vm = instantiate(program), words = new Constants(constants), call = vm.call.bind(vm);
  const inserts = new Set([...(program.module as unknown as { names: ReadonlyMap<number, string> }).names].filter(([, name]) => /^(insert|tally) /.test(name)).map(x => x[0]));
  let n = 0, version = 0;
  vm.call = (f, args) => { if (inserts.has(f)) n++; return call(f, args); };
  return (batch: readonly Edit[]) => {
    vm.invoke('begin', [version++ ? 0 : 1]);
    for (const { name, row } of batch) vm.invoke('insert ' + name, row.map(v => words.word(v)));
    n = 0;
    vm.invoke('update', [2 ** 31 - 1, 0]);
    return n;
  };
}
export const attempts = (db: Database) => db.report.components.reduce((n, c) => n + c.attempts, 0);
const insert = (batch: readonly Edit[]) => (b: Batch) => { for (const { name, row } of batch) b.insert(name, ...row); };
const keyOf = ({ name, row }: Edit) => name + tupleKey(row);

/** Rows, additions and removals of each relation, sorted. */
type State = Record<string, readonly [rows: string[], added: string[], removed: string[]]>;
interface Observed { relation(name: string): Snapshot; changes(name: string): Changes }
const stateOf = (db: Observed, names: readonly string[]): State =>
  Object.fromEntries(names.map(n => { const { added, removed } = db.changes(n); return [n, [sorted(db.relation(n).rows()), sorted(added), sorted(removed)]]; }));
/** What an updated database should say, from the rows of a new one before and after the batch. */
function change(before: State, now: State): State {
  return Object.fromEntries(Object.entries(now).map(([n, [rows]]) => {
    const old = before[n]?.[0] ?? [], was = new Set(old), is = new Set(rows);
    return [n, [rows, rows.filter(x => !was.has(x)), old.filter(x => !is.has(x))]];
  }));
}
/** Errors that random programs may end with. Only linear memory says that something is too large. */
const expected = /without end|needs integers|too large/;
function attempt<T>(work: () => T): T | Error {
  try { return work(); } catch (error) { if (error instanceof Error && expected.test(error.message)) return error; throw error; }
}
/** Did the compiler refuse the program? Then the textbook has to refuse it, too. */
export function refused(compile: () => unknown, rules: string): boolean {
  try { compile(); return false; } catch (error) {
    if (!/can still change|its own negation/.test(String(error))) throw error;
    assert.ok(refuses(rules), `only we refuse this: ${error}\n${rules}`);
    return true;
  }
}

/**
 * With every strategy: batches with insertions and removals. Some databases never give up a repair, and some do so soon.
 * Beside every second program one in linear memory. Half of these have so little room that relations grow in the middle of a repair, and
 * begin without the functions for removals.
 */
export function maintain(seed: number, programs: number, features: Features = {}) {
  const r = random(seed), done = { programs: 0, refused: 0, endless: 0, failed: 0, batches: 0, rows: 0, added: 0, removed: 0, repaired: 0, 'gave up': 0, 'started again': 0, improved: 0, 'not in the textbook': 0, memory: 0, 'memory repaired': 0, 'memory gave up': 0, 'memory restarts': 0 };
  for (let i = 0; i < programs; i++) {
    const { source, rules, facts, constants } = r.program({ ...features, wild: features.best && i % 5 === 0 }), g = datalog.compiler(source, inputs);
    if (refused(() => g.get('program'), rules)) { done.refused++; continue; }
    const names = g.get('bound').predicates.map(p => p.name), compiled = Object.values(datalog.strategies).map(s => g.set('strategy', s).get('program'));
    const evaluate = (facts: Iterable<Edit>): Database | Error => attempt(() => datalog.open(datalog.compiler(print(facts) + rules, inputs).get('program')));
    const shares = compiled.map((_, j) => [Infinity, .6, .2][(i + j) % 3]);
    const first = evaluate(facts), databases = compiled.map((p, j) => attempt(() => datalog.open(p, { repair: shares[j] })));
    if (first instanceof Error) {
      assert.ok(databases.every(db => db instanceof Error), source);
      done.endless++;
      continue;
    }
    done.programs++;
    // Making a module takes longer than running all batches, and WebAssembly still longer.
    const half = i >> 1, chosen = Object.values(datalog.strategies)[half % 3], share = [Infinity, .6, Infinity, .2, Infinity, Infinity, .6, 0][half % 8], engine = half % 16 ? 'mid' : 'wasm';
    const lowered = withMid(datalog.compiler(source, inputs), half % 2 ? { rows: 1024, repairs: true } : { rows: 16 }).set('strategy', chosen);
    const opened = i % 2 ? undefined : attempt(() => open(lowered.get('mid'), { engine, repair: share }));
    let memory = opened instanceof Error ? undefined : opened;       // a sum can be too large
    const snapshots: { snapshot: Snapshot; rows: string[]; what: string }[] = [];
    let now = new Map(facts.map(f => [keyOf(f), f])), state = change({}, stateOf(first, names));
    for (let k = 0; k < 5; k++) {
      const known = [...now.values()], next = new Map(now), batch = k ? [
        ...r.batch(constants, { wrong: features.best }).map(e => ({ ...e, present: true })),
        ...k % 2 ? r.list(r.int(4), () => ({ ...r.pick(known), present: false })) : [],
      ] : [];
      for (const { present, ...e } of batch) if (present) next.set(keyOf(e), e); else next.delete(keyOf(e));
      const what = `after batch ${k} ${batch.map(e => (e.present ? '+' : '-') + keyOf(e))}\n${source}`;
      const fresh: Database | Error = k ? evaluate(next.values()) : first;
      if (!(fresh instanceof Error)) {
        const rows = stateOf(fresh, names);
        const book = k % 2 ? undefined : reference(rules, [...next.values()]);
        if (book) for (const n of names) assert.deepEqual(rows[n][0], book(n), `${n} in the textbook ${what}`);
        else if (k % 2 === 0) done['not in the textbook']++;
        [state, now] = [change(k ? state : {}, rows), next];
        if (k) done.batches++;
      } else done.failed++;
      for (const [j, db] of (databases as Database[]).entries()) {
        const { version } = db.report, late = limits(db, compiled[j], shares[j]);
        if (k) {
          const error = attempt(() => db.apply(b => { for (const { name, row, present } of batch) b[present ? 'insert' : 'remove'](name, ...row); }));
          assert.equal(error instanceof Error, fresh instanceof Error, `${error} ${what}`);
        }
        assert.equal(db.report.version, version + (k && !(fresh instanceof Error) ? 1 : 0));
        assert.deepEqual(stateOf(db, names), state, `strategy ${j} ${what}`);
        assert.equal(db.report.rows, Object.values(state).reduce((n, [rows]) => n + rows.length, 0));
        assert.ok(db.report.peakLiveRows >= db.report.rows);
        assert.deepEqual([...remembered(db, compiled[j])], [], `strategy ${j} ${what}`);
        if (!k || fresh instanceof Error) continue;
        assert.deepEqual([...late()], [], `strategy ${j} ${what}`);
        for (const { mode, predicates, repair } of db.report.components) {
          if (mode === 'repair') done.repaired++;
          else if (mode === 'rebuild') done[repair ? 'gave up' : 'started again']++;
          else if (predicates.some(p => state[p][2].length)) done.improved++;
        }
      }
      const apply = (b: Batch) => { for (const { name, row, present } of batch) b[present ? 'insert' : 'remove'](name, ...row); };
      beside: if (memory) {
        const db = memory, told = `linear memory, share ${share} ${what}`, program = g.set('strategy', chosen).get('program'), { version } = db.report, late = db.past.length ? limits(db, program, share) : () => [], error = k ? attempt(() => db.apply(apply)) : undefined;
        if (error instanceof Error && !(fresh instanceof Error)) {
          assert.match(error.message, /too large/, told);
          memory = undefined;
          break beside;
        }
        assert.equal(error instanceof Error, fresh instanceof Error, `${error} ${told}`);
        assert.equal(db.report.version, version + (k && !(fresh instanceof Error) ? 1 : 0));
        assert.deepEqual(stateOf(db, names), state, told);
        if (db.past.length) assert.deepEqual([...rememberedInMemory(db, program)], [], told);
        for (const name of names) snapshots.push({ snapshot: db.relation(name), rows: state[name][0], what: name + ' ' + told });
        if (!k || fresh instanceof Error) break beside;
        done.memory++;
        assert.deepEqual([...late()], [], told);
        done['memory restarts'] += db.report.restarts;
        for (const { mode, repair } of db.report.groups ?? []) if (repair) done[mode === 'repair' ? 'memory repaired' : 'memory gave up']++;
      }
      for (const [rows, added, removed] of Object.values(state)) { done.rows += rows.length; if (k) { done.added += added.length; done.removed += removed.length; } }
    }
    for (const { snapshot, rows, what } of snapshots) assert.deepEqual([snapshot.size, sorted(snapshot.rows())], [rows.length, rows], 'old snapshot of ' + what);
  }
  return done;
}

/** Linear memory after batches of insertions, on both engines, and with so little room that relations grow. */
export function compare(seed: number, programs: number, features: Features = {}) {
  const r = random(seed), done = { programs: 0, batches: 0, added: 0, removed: 0, matches: 0, 'more matches': 0, 'only gained': 0, 'negated and lost': 0, 'sums again': 0, 'sums that stay': 0, restarts: 0, snapshots: 0, endless: 0, failed: 0, 'too large': 0 };
  for (let i = 0; i < programs; i++) {
    const { source, rules, facts, constants } = r.program(features), strategy = r.pick(Object.values(datalog.strategies));
    const g = withMid(datalog.compiler(source, inputs), { rows: 1024 }).set('strategy', strategy);
    // Linear memory computes a group again when it loses rows. So the database does the same here.
    const program = g.get('program'), lowered = g.get('mid'), names = program.bound.predicates.map(p => p.name);
    // Making a WebAssembly module takes longer than running all batches. `small` makes one for each growth.
    const options = { engine: i % 4 ? 'mid' : 'wasm', plan: i % 8 > 3 && i % 4 < 2 ? mid.standard : undefined } as const;
    const first = attempt(() => datalog.open(program, { repair: 0 })), linear = attempt(() => open(lowered, options)), small = attempt(() => open(lowered.resized(8), i % 16 ? { engine: 'mid' } : options));
    if (first instanceof Error || linear instanceof Error || small instanceof Error) {
      for (const error of [first, linear, small]) assert.match(String(error), /without end/, source);
      done.endless++;
      continue;
    }
    const updated = first, both: readonly LinearDatabase[] = [linear, small], count = matches(lowered), bySum = new Set(program.bound.predicates.filter(p => p.aggregate === 'sum').map(p => p.name));
    const all: Edit[] = [...facts];
    const snapshots: { snapshot: Snapshot; rows: string[]; what: string }[] = [];
    let state: State = {}, failed = 0;
    done.programs++;
    for (let k = 0; k < 5; k++) {                                    // batch 0 has the facts of the program
      const batch = k ? r.batch(constants, { wrong: features.best }) : facts, what = `after batch ${k} ${batch.map(keyOf)}, ${strategy.name}, ${options.engine}\n${source}`;
      if (k) {
        const errors: string[] = [updated, ...both].map(db => attempt(() => db.apply(insert(batch)))).map(x => x instanceof Error ? x.message : '');
        if (errors[1]) {
          assert.ok(errors[2] && (errors[0] || /too large/.test(errors[1])), `${errors.join(' / ')} ${what}`);
          for (const db of both) assert.deepEqual([stateOf(db, names), db.report.version], [state, k - 1 - failed], what);
          done.failed++;
          failed++;
          if (errors[0]) continue;
          done['too large']++;                                       // the database goes on without the others
          break;
        }
        assert.deepEqual(errors, ['', '', ''], what);
        all.push(...batch);
        done.batches++;
      }
      state = change(state, stateOf(datalog.open(datalog.compiler(print(all) + rules, inputs).get('program')), names));
      // Four cases with more matches. A relation has started again and only gained rows: its readers take all of it as new.
      // A negated relation has only lost rows: the database takes that as an insertion. And a sum reads a derived relation that
      // has only gained rows: if it could have lost some, linear memory cannot be sure that its new rows are new. And a sum with a
      // new match can have the same value as before: linear memory has a new row for it, which is read again if there are others.
      const n = count(batch), m = attempts(updated), gained = updated.report.components.some(c => c.mode === 'rebuild' && c.predicates.some(p => state[p][1].length && !state[p][2].length));
      const { components } = updated.report, turned = program.plans.some(({ component: { predicates, negated } }) => negated.some(p => state[p.name][2].length) && components.some(c => c.mode === 'insert' && c.predicates[0] === predicates[0].name));
      const again = program.plans.some(({ component: { predicates: [p], read } }) => p.aggregate === 'sum' && read.some(q => !q.input && state[q.name][1].length) && components.some(c => c.mode === 'insert' && c.predicates[0] === p.name));
      const stay = components.some(c => c.mode === 'insert' && c.predicates.some(p => bySum.has(p) && state[p][1].length && !state[p][2].length));
      if (again) done['sums again']++;
      if (stay) done['sums that stay']++;
      if (gained) done['only gained']++;
      if (turned) done['negated and lost']++;
      if (n !== m) { assert.ok(n > m && (gained || turned || again || stay), `${n} matches, not ${m} ${what}`); done['more matches']++; }
      done.matches += n;
      done.restarts += small.report.restarts;
      assert.deepEqual(stateOf(linear, names), state, what);
      assert.deepEqual(stateOf(updated, names), state, what);
      for (const name of names) {
        assert.deepEqual(small.relation(name).rows(), linear.relation(name).rows(), `${name} has another order ${what}`);
        assert.deepEqual(small.changes(name), linear.changes(name));
        if (k) { done.added += state[name][1].length; done.removed += state[name][2].length; }
        for (const db of both) snapshots.push({ snapshot: db.relation(name), rows: state[name][0], what: `${name} ${what}` });
      }
    }
    for (const { snapshot, rows, what } of snapshots) { assert.deepEqual([snapshot.size, sorted(snapshot.rows())], [rows.length, rows], 'old snapshot of ' + what); done.snapshots++; }
  }
  return done;
}

/** Two questions for each program, before and after a batch. The rows of the whole program that fit are the answers. */
export function questions(seed: number, programs: number, features: Features = {}) {
  const r = random(seed), done = { programs: 0, asked: 0, answered: 0 };
  for (let i = 0; i < programs; i++) {
    const { source, relations, constants } = r.program(features), all = attempt(() => datalog.open(datalog.compiler(source, inputs).get('program')));
    if (all instanceof Error) continue;                              // no end
    const derived = Object.keys(relations).filter(n => !(n in INPUTS)), batch = r.batch(constants);
    const asked = r.list(2, () => {
      const name = r.pick(r.next() < .9 ? derived : Object.keys(INPUTS)), { arity, number } = relations[name];
      const args = r.list(arity, (): Value | null => r.next() < .6 ? r.pick(constants) : null);
      if (number) args[arity - 1] = r.next() < .3 ? BigInt(r.int(5)) : null;
      const g = withMid(withQuestion(datalog.compiler(source, inputs), { name, args }), { rows: 256 }), database = datalog.open(g.get('program'));
      // Making the module takes most of the time, and the plans are the same.
      return { name, args, databases: i % 10 ? [database] : [database, open(g.get('mid'), { engine: 'mid' })] };
    });
    done.programs++;
    for (const edit of [undefined, insert(batch)]) {
      if (edit && attempt(() => all.apply(edit)) instanceof Error) break;
      for (const { name, args, databases } of asked) {
        const answers = (db: Observed, name: string) => sorted(db.relation(name).rows().filter(row => row.every((x, k) => args[k] === null || args[k] === x))), want = answers(all, name);
        for (const db of databases) {
          if (edit) db.apply(edit);
          assert.deepEqual(answers(db, answersOf({ name, args })), want, `${name}(${args.map(a => a ?? '?')})${edit ? ` after ${batch.map(keyOf)}` : ''}\n${source}`);
        }
        if (edit) { done.asked++; if (want.length) done.answered++; }
      }
    }
  }
  return done;
}
