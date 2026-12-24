// `count` and `sum` by name, in the database and in linear memory. Random ones are in the tests of each of them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Batch, Changes } from '../src/index.ts';
import { datalog } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import { MOST } from '../src/constants.ts';
import { compile, message, text } from './directed.ts';
import { remembered, rememberedInMemory } from './heights.ts';

interface Opened { apply(edit: (b: Batch) => void): unknown; changes(name: string): Changes; relation(name: string): { readonly size: number; rows(): readonly any[] }; report: any }
/** The database that adds the difference, one that starts again, and linear memory: the plain module, and the one that can lose rows, on both engines. */
function all(source: string, rows = 64) {
  const g = withMid(compile(source), { rows }), program = g.get('program'), lowered = g.get('mid'), repair = Infinity;
  const [db, again] = [{ repair }, { repair: 0 }].map(o => datalog.open(program, o)), memory = [open(lowered), open(lowered.repairing(), { repair }), open(lowered.repairing(), { engine: 'mid', repair }), open(lowered.repairing(), { repair: 0 })];
  const every: readonly Opened[] = [db, again, ...memory];
  return {
    db, memory, every,
    /** What all of them say about a relation: its rows, and what the last batch has added and removed. */
    says(name: string) {
      const [first, ...others] = every.map(d => { const { added, removed } = d.changes(name); return [d.relation(name).rows(), added, removed].map(text); });
      for (const other of others) assert.deepEqual(other, first);
      for (const { size, rows } of every.map(d => d.relation(name)).map(r => ({ size: r.size, rows: r.rows() }))) assert.equal(size, rows.length);
      for (const d of [db, again]) assert.deepEqual([...remembered(d, program)], []);
      for (const d of memory) if (d.report.groups) assert.deepEqual([...rememberedInMemory(d, program)], []);
      return first;
    },
    apply(edit: (b: Batch) => void) { for (const d of every) d.apply(edit); },
  };
}
const roads = 'w(a, b, 5). w(a, c, 5). w(a, c, 7). w(b, c, 1). ';

test('count and sum stand in the last column of a head, and may be mixed with each other only', () => {
  const t = 't(X, sum(C)) :- w(X, Y, C). ', refused: [string, string][] = [
    ['t(count(X), Y) :- w(X, Y, C).', 'count(…) must be the last column at offset 12'],
    ['t(X) :- w(X, Y, count(C)).', 'count(…) belongs in the head of a rule at offset 21'],
    ['t(a, sum(1)).', 'a fact has no sum(…) at offset 12'],
    ['t(X, count(C + 1)) :- w(X, Y, C).', 'count(…) takes one term at offset 16'],
    ['t(X, count(Z)) :- w(X, Y, C).', 'unbound head variable Z'],
    ['t(X, sum(none)) :- f(X).', 't: sum needs integers, and none is none'],
    [t + 't(X, min(C)) :- w(X, Y, C).', 'the rules of t disagree about its last column: sum(…) and min(…)'],
    ['t(X, C) :- w(X, Y, C). t(X, count(C)) :- w(X, Y, C).', 'the rules of t disagree about its last column: a plain column and count(…)'],
    // what a sum adds up has to be finished
    [t + 't(X, sum(C)) :- w(X, Y, D), t(Y, C).', 't depends on its own sum, through t'],
    [t + 'g(X) :- t(X, 12). w2(X, Y, C) :- w(X, Y, C), g(X). t(X, count(Y)) :- w2(X, Y, C).', 't depends on its own sum, through w2'],
  ];
  for (const [source, message] of refused) assert.throws(() => compile(source).get('program'), { message }, source);
  const [{ sum, variables }, other] = compile('t(X, count(Y)) :- w(X, Y, C). t(X, sum(C + 1)) :- w(X, Y, C).').get('bound').rules;
  assert.deepEqual([sum!.of, variables, other.sum!.of], [[1n], ['X', 'Y', 'C', 'count(…)'], [2, 1n]]);
  assert.deepEqual(compile('count(a). sum(count) :- count(X).').get('bound').predicates.slice(-2).map(p => [p.name, p.arity, p.aggregate]), [['count', 1, undefined], ['sum', 1, undefined]]);
});

test('each match counts, whatever its values, and a key without a match has no row', () => {
  const d = all(roads + `f(a). f(z).
    total(X, sum(C)) :- w(X, Y, C). roads(X, count(Y)) :- w(X, Y, C). to(X, Y) :- w(X, Y, C). next(X, count(Y)) :- to(X, Y).
    both(X, count(Y)) :- w(X, Y, C). both(X, count(Y)) :- w(Y, X, C). zero(X, sum(0)) :- f(X). zero(X, count(Y)) :- w(X, Y, C).
    all(count(X)) :- w(X, Y, C). more(X, sum(C + C + 10)) :- w(X, Y, C).`);
  const rows = () => ['total', 'roads', 'next', 'both', 'zero', 'all', 'more'].map(n => d.says(n)[0]);
  assert.deepEqual(rows(), ['a17 b1', 'a3 b1', 'a2 b1', 'a3 b2 c3', 'a3 b1 z0', '4', 'a64 b12']);
  d.apply(b => b.remove('w', 'b', 'c', 1n));
  assert.deepEqual(rows(), ['a17', 'a3', 'a2', 'a3 b1 c2', 'a3 z0', '3', 'a64']);
  d.apply(b => { for (const [y, c] of [['b', 5n], ['c', 5n], ['c', 7n]] as const) b.remove('w', 'a', y, c); });
  assert.deepEqual(rows(), ['', '', '', '', 'a0 z0', '', '']);
  assert.deepEqual(d.says('zero').slice(1), ['a0', 'a3']);
});

test('a batch adds the matches that it gains and takes away those that it loses', () => {
  const d = all(roads + 't(X, sum(C)) :- w(X, Y, C), not c(Y). big(X) :- t(X, 17). n(count(X)) :- t(X, C).');
  const batch = (edit: (b: Batch) => void) => { d.apply(edit); return d.says('t'); };
  assert.deepEqual(d.says('t'), ['a17 b1', 'a17 b1', '']);
  assert.deepEqual(batch(b => b.remove('w', 'a', 'b', 5n).insert('w', 'a', 'd', 2n).insert('w', 'a', 'e', 3n)), ['a17 b1', '', '']);     // the same sum from other matches
  assert.deepEqual(d.db.report.components.map(c => [c.predicates[0], c.mode, c.attempts, c.repair?.matches]), [['t', 'repair', 2, 1]]);    // nobody has to look at it
  assert.deepEqual(d.memory[1].report.groups!.map(g => [g.predicates[0], g.mode, g.repair?.matches]), [['t', 'repair', 1], ['big', 'none', undefined], ['n', 'none', undefined]]);
  assert.deepEqual(batch(b => b.insert('c', 'c')), ['a5', 'a5', 'a17 b1']);              // c is closed: three matches are gone
  assert.deepEqual([d.says('big'), d.says('n')], [['', '', 'a'], ['1', '1', '2']]);
  assert.deepEqual(batch(b => b.remove('c', 'c').insert('c', 'd').insert('c', 'e')), ['a12 b1', 'a12 b1', 'a5']);
  // the last match of a key goes, and another one comes
  assert.deepEqual(batch(b => b.remove('w', 'b', 'c', 1n).insert('w', 'b', 'f', 1n)), ['a12 b1', '', '']);
  assert.deepEqual(batch(b => b.remove('w', 'b', 'f', 1n)), ['a12', '', 'b1']);
  assert.deepEqual(batch(b => b.insert('w', 'b', 'f', 4n).insert('w', 'b', 'g', -4n)), ['a12 b0', 'b0', '']);                         // a sum of 0 is a row
});

test('a match that two new rows give, or a new row and one that has come back, counts once', () => {
  // The path ab goes out and comes back, and p starts again where nothing is repaired: its old rows have new numbers.
  const d = all(`w(a, x, 1). w(a, y, 1). w(b, x, 1). f(u). c(v). edge(a, c). edge(c, b). edge(b, c). edge(a, b). path(X, Y) :- edge(X, Y). path(X, Z) :- path(X, Y), edge(Y, Z).
    p(X) :- w(X, Y, C). n(X, count(Y)) :- p(X), f(Y). open(X, count(Y)) :- not c(Y), w(X, Y, C). shut(X, count(Y)) :- w(X, Y, C), not c(Y). from(X, count(Z)) :- path(X, Y), f(Z).`);
  const rows = () => ['n', 'open', 'shut', 'from'].map(n => d.says(n)[0]);
  assert.deepEqual(rows(), ['a1 b1', 'a2 b1', 'a2 b1', 'a2 b2 c2']);
  d.apply(b => b.remove('w', 'a', 'x', 1n).insert('w', 'd', 'x', 1n).insert('f', 'z').remove('edge', 'a', 'b').insert('edge', 'x', 'y').remove('c', 'v').insert('w', 'a', 'v', 1n));
  assert.deepEqual(rows(), ['a2 b2 d2', 'a2 b1 d1', 'a2 b1 d1', 'a4 b4 c4 x2']);
});

test('without repairs, a relation that starts again has all its rows at the end: a sum over it must not add them once more', () => {
  const d = all('w(a, x, 1). w(b, x, 1). w(b, y, 1). f(u). p(X) :- w(X, Y, C), not c(Y). n(X, count(Y)) :- p(X), f(Y). one(X) :- n(X, 1).');
  d.apply(b => b.insert('c', 'y').insert('w', 'd', 'x', 1n));                            // a and b stay in p, and d is new
  assert.deepEqual([d.says('p'), d.says('n')], [['a b d', 'd', ''], ['a1 b1 d1', 'd1', '']]);
  d.apply(b => b.insert('f', 'v'));                                                      // what followed from the old sums has to go
  assert.deepEqual([d.says('n'), d.says('one')], [['a2 b2 d2', 'a2 b2 d2', 'a1 b1 d1'], ['', '', 'a b d']]);
  assert.equal(d.memory[0].report.groups, undefined);                                    // still the module without repairs
});

test('a sum over best values: in one batch, one of them improves and another one gets worse', () => {
  const d = all(`w(s, x, 9). w(s, y, 4). w(s, z, 1). w(z, y, 1). c(x).
    time(s, min(0)) :- w(s, X, C). time(Y, min(T + C)) :- time(X, T), w(X, Y, C). all(sum(T)) :- time(X, T). some(sum(T)) :- time(X, T), not c(X).`);
  const rows = () => ['time', 'all', 'some'].map(n => d.says(n));
  assert.deepEqual(rows().map(r => r[0]), ['s0 x9 y2 z1', '12', '3']);
  d.apply(b => b.remove('w', 'z', 'y', 1n).insert('w', 'z', 'x', 1n));                   // x: 9 to 2, y: 2 to 4
  assert.deepEqual(rows(), [['s0 x2 y4 z1', 'x2 y4', 'x9 y2'], ['7', '7', '12'], ['5', '5', '3']]);
  d.apply(b => b.insert('w', 'z', 'y', 1n).remove('w', 'z', 'x', 1n).insert('w', 's', 'x', 4n));       // x: 2 to 4, y: 4 to 2, and the sum stays
  assert.deepEqual(rows(), [['s0 x4 y2 z1', 'x4 y2', 'x2 y4'], ['7', '', ''], ['3', '3', '5']]);
});

test('one new edge visits one row and changes one key, however many rows the key has', () => {
  const next = (i: number) => `w(${'ab'[i % 2]}, n${i}, 1). `, d = all(Array.from({ length: 400 }, (_, i) => next(i)).join('') + 'n(X, count(Y)) :- w(X, Y, C).', 1024);
  for (const edit of [(b: Batch) => b.insert('w', 'a', 'x', 1n), (b: Batch) => b.remove('w', 'a', 'n0', 1n)]) {
    d.apply(edit);
    assert.equal(d.says('n').slice(1).join().replace(/\d+/g, ''), 'a,a');
    const [{ visited, attempts, novel, repair }] = d.db.report.components;
    assert.deepEqual([visited + (repair?.searched ?? 0), attempts + (repair?.matches ?? 0), novel], [1, 1, 1]);
  }
  assert.deepEqual(d.memory[1].report.groups![0].repair, { matches: 1, searches: 0, searched: 1, out: 0, back: 0 });
});

test('it can give up when it has taken some matches away, and then it adds up the others from the start', () => {
  const source = Array.from({ length: 60 }, (_, i) => `w(${'ab'[i % 2]}, n${i}, ${i}). `).join('') + 'w(c, x, 5). t(X, sum(C)) :- w(X, Y, C).', g = withMid(compile(source), { rows: 128, repairs: true }), program = g.get('program');
  const modes = new Set<string>();
  for (let share = 0; share <= 1; share += .05) {
    const db = datalog.open(program, { repair: share }), memory = open(g.get('mid'), { repair: share });
    for (const d of [db, memory] as Opened[]) {
      // The sum of c stays the same. Its first row is then one that the attempt has left behind.
      d.apply(b => { b.remove('w', 'c', 'x', 5n).insert('w', 'c', 'y', 5n); for (let i = 0; i < 40; i++) b.remove('w', 'ab'[i % 2], 'n' + i, BigInt(i)); });
      const { added, removed } = d.changes('t');
      assert.deepEqual([d.relation('t').rows(), added, removed].map(text), ['a490 b500 c5', 'a490 b500', 'a870 b900'], `share ${share}`);
    }
    assert.deepEqual([[...remembered(db, program)], [...rememberedInMemory(memory, program)]], [[], []]);
    const [work] = db.report.components, [group] = memory.report.groups!, matches = work.repair?.matches;
    assert.deepEqual([group.mode, group.repair?.matches], [work.mode, matches]);
    modes.add(work.mode === 'repair' ? 'all' : matches ? 'some' : 'none');
  }
  assert.deepEqual([...modes], ['none', 'some', 'all']);
});

test('only the sum itself has to fit into linear memory, and a batch that fails changes nothing', () => {
  const d = all(`w(a, x, ${MOST}). w(b, y, 1). t(X, sum(C)) :- w(X, Y, C). u(X, min(C + C)) :- w(X, y, C). n(count(X)) :- t(X, C), u(X, D).`);
  d.apply(b => b.insert('w', 'a', 'z', 5n).insert('w', 'a', 'v', -10n));
  const large = `a${MOST - 5n} b1`;
  assert.deepEqual([d.says('t')[0], d.says('n')[0]], [large, '1']);
  // u fails after t is finished: the sums and the numbers of matches have to be the old ones
  const failures = (edit: (b: Batch) => void) => d.every.map(x => message(() => x.apply(edit))), before = () => [d.says('t')[0], d.says('n')[0]];
  assert.deepEqual(new Set(failures(b => b.insert('w', 'b', 'z', 3n).remove('w', 'a', 'v', -10n).insert('w', 'c', 'y', 'none'))), new Set(['t: sum needs integers, and none is none']));
  assert.deepEqual(before(), [large, '1']);
  const [one, two, ...others] = failures(b => b.insert('w', 'b', 'z', 3n).insert('w', 'a', 'x', 'none'));
  assert.deepEqual([one, two, ...others], Array(6).fill('t: sum needs integers, and none is none'));
  assert.deepEqual(before(), [large, '1']);
  // the database has no limit
  for (const m of d.memory) assert.match(message(() => m.apply(b => b.insert('w', 'a', 'q', 100n))), /^t: a sum is too large for linear memory/);
  assert.deepEqual(before(), [large, '1']);
  d.db.apply(b => b.insert('w', 'a', 'q', 100n));
  assert.equal(text(d.db.relation('t').rows()), `a${MOST + 95n} b1`);
});

test('a group behind a sum fails: the sum and its number of matches are those from before the batch', () => {
  const d = all('w(a, x, 1). w(b, y, 2). t(X, count(Y)) :- w(X, Y, C). m(max(C)) :- t(X, N), w(X, Y, C).');
  for (let k = 0; k < 2; k++) {
    for (const x of d.every) assert.equal(message(() => x.apply(b => b.remove('w', 'a', 'x', 1n).insert('w', 'b', 'z', 'none').insert('w', 'c', 'z', 4n))), 'm: max needs integers, and none is none');
    assert.deepEqual([d.says('t')[0], d.says('m')[0]], ['a1 b1', '2']);
  }
  d.apply(b => b.remove('w', 'b', 'y', 2n));
  assert.deepEqual([d.says('t'), d.says('m')], [['a1', '', 'b1'], ['1', '1', '2']]);
});

test('sums move with their numbers of matches when a relation grows, and dead rows are left behind', () => {
  const source = 'w(a, x, 0). t(X, sum(C)) :- w(X, Y, C). big(X) :- t(X, 6).', d = all(source, 2);
  for (let k = 1; k < 40; k++) d.apply(b => { b.insert('w', 'a', 'y' + k, BigInt(k)); if (k > 3) b.remove('w', 'a', 'y' + (k - 3), BigInt(k - 3)); });
  assert.deepEqual([d.says('t'), d.says('big')[0]], [['a114', 'a114', 'a111'], '']);
  for (const m of d.memory) assert.ok(m.report.relations.every(r => r.room <= 64), JSON.stringify(m.report.relations));
});
