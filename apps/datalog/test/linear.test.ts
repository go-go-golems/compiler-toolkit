import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { answersOf, withQuestion } from '../src/demand.ts';
import { datalog } from '../src/index.ts';
import type { Batch, Insertions, Row } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import type { LinearDatabase, LowerOptions } from '../src/mid.ts';
import { compare, sorted } from './updates.ts';

const rules = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).';
const paths = (options: LowerOptions = { rows: 64 }) => withMid(datalog.compiler('edge(a,b). edge(b,c). edge(c,a). edge(c,d). ' + rules), options).get('mid');
const text = (rows: readonly Row[]) => rows.map(r => r.map(x => typeof x === 'object' ? x.text : x).join('')).join(' ');
const engines = ['mid', 'wasm'] as const;

test('random batches: the rows and additions of new databases, and the matches of an updated one', () => {
  const { batches, added, restarts } = compare(7, 30);
  assert.ok(batches === 120 && added > 300 && restarts > 40);
});

test('random batches with negated goals: removed rows, too, and old snapshots', () => {
  const { batches, removed, 'only gained': gained, snapshots } = compare(8, 50, { not: true });
  assert.ok(batches === 200 && removed > 10 && gained > 20 && snapshots > 4000);
});

test('random batches with best values: also those that fail, and sums that are too large', () => {
  const { batches, removed, matches, failed, 'too large': large } = compare(9, 50, { not: true, best: true });
  assert.ok(batches > 150 && removed > 40 && matches > 4000 && failed > 10 && large > 0);
});

test('dead rows are left behind when a relation is full, or before a batch when they are most of many rows', () => {
  const lonely = (nodes: number, rows: LowerOptions['rows']) => withMid(datalog.compiler(Array.from({ length: nodes }, (_, i) => `f(${i}).`).join(' ') + ' p(X) :- f(X), not c(X).', s => s.input('c', 1)), { rows }).get('mid');
  const told = (db: LinearDatabase, name = 'p') => { const { rows, dead, room } = db.report.relations.find(r => r.name === name)!; return [rows, dead, room, db.report.restarts]; };
  for (const engine of engines) for (const [nodes, want] of [
    [3, [[3, 3, 16, 0], [3, 6, 16, 0], [3, 9, 16, 0], [3, 12, 16, 0], [3, 3, 16, 1], [3, 6, 16, 0]]],                       // a new start
    [9, [[9, 9, 32, 1], [9, 18, 32, 0], [9, 9, 32, 1], [9, 18, 32, 0]]],                                                  // more room, then a new start
  ] as const) {
    const db = open(lonely(nodes, 16), { engine }), first = db.relation('p');
    want.forEach((w, i) => { db.apply(b => b.insert('c', 'x' + i)); assert.deepEqual([told(db), db.changes('p')], [w, { added: [], removed: [] }]); });
    assert.equal(first.rows().length, nodes);
  }
  // 16 rows would fit without the dead one, but the next batch would not. So a relation that is more than half full gets more room.
  const best = open(withMid(datalog.compiler('p(X, min(C)) :- w(X, C).', s => s.input('w', 2)), { rows: { w: 64, p: 16 } }).get('mid'));
  const add = (from: number, to: number, value: bigint) => { best.apply(b => { for (let x = from; x < to; x++) b.insert('w', BigInt(x), value); }); return told(best); };
  assert.deepEqual([add(0, 9, 5n), add(0, 1, 4n), add(9, 16, 5n)], [[9, 0, 16, 0], [9, 1, 16, 0], [16, 0, 32, 1]]);
  const nodes = 40000, db = open(lonely(nodes, { f: 2 ** 16, c: 16, p: 2 ** 17 })), first = db.relation('p');
  const rows = Array.from({ length: 5 }, (_, i) => { db.apply(b => b.insert('c', BigInt(i))); return told(db); });
  assert.deepEqual(rows, [[39999, 40000, 2 ** 17, 0], [39998, 79999, 2 ** 17, 0], [39997, 39998, 2 ** 17, 0], [39996, 79995, 2 ** 17, 0], [39995, 39996, 2 ** 17, 0]]);
  assert.deepEqual([first.size, new Set(first.rows().map(String)).size, db.changes('p').removed], [nodes, nodes, [[4n]]]);
});

test('two updates of a small graph, row by row', () => {
  for (const engine of engines) {
    const db = open(paths(), { engine }), first = db.relation('path');
    assert.equal(text(db.changes('path').added), 'cd ca bc ab ac bd ba cb cc bb ad aa');
    db.apply(b => b.insert('edge', 'd', 'e'));
    assert.equal(text(db.changes('path').added), 'de ae be ce');
    assert.equal(text(db.changes('edge').added), 'de');
    const second = db.relation('path');
    db.apply(b => b.insert('edge', 'e', 'a'));
    assert.equal(text(db.changes('path').added), 'ea da db eb ec dc dd ed ee');
    assert.deepEqual([first.size, first.rows().length, second.size, second.rows().length, db.relation('path').size], [12, 12, 16, 16, 25]);
    db.apply(() => {});
    assert.deepEqual(db.changes('path'), { added: [], removed: [] });
    const { version, rows, restarts, relations } = db.report;
    assert.deepEqual([version, rows, restarts, relations], [3, 31, 0, [
      { name: 'edge', rows: 6, dead: 0, room: 64 }, { name: 'path', rows: 25, dead: 0, room: 64 },
    ]]);
    assert.ok(Object.isFrozen(db.relation('path').rows()[0]));
  }
});

test('a full relation grows inside a batch, and nobody can tell', () => {
  for (const engine of engines) {
    const small = open(paths({ rows: { edge: 64, path: 1 } }), { engine }), roomy = open(paths({ rows: 256 }), { engine });
    const room = () => small.report.relations.map(r => r.room);
    assert.deepEqual([room(), small.report.restarts], [[64, 16], 4]);
    const both = (edit: (b: Insertions) => void) => {
      for (const db of [small, roomy]) db.apply(edit);
      for (const name of ['edge', 'path']) {
        assert.deepEqual(small.relation(name).rows(), roomy.relation(name).rows());
        assert.deepEqual(small.changes(name), roomy.changes(name));
      }
    };
    const old = small.relation('path');
    both(b => b.insert('edge', 'd', 'e'));
    assert.deepEqual([room(), small.report.restarts, small.relation('path').size], [[64, 16], 0, 16]);
    const full = small.relation('path');
    both(b => b.insert('edge', 'e', 'a'));
    assert.deepEqual([room(), small.report.restarts], [[64, 32], 1]);
    both(b => { for (let i = 0; i < 5; i++) b.insert('edge', 'a', 'n' + i).insert('edge', 'n' + i, 7n + BigInt(i)); });    // 25 + 50 paths
    assert.deepEqual([room(), small.report.restarts], [[64, 128], 2]);
    both(b => b.insert('edge', datalog.string('a'), 'a'));
    assert.equal(small.report.restarts, 0);
    assert.deepEqual([text(old.rows()), text(full.rows())], [text(roomy.relation('path').rows().slice(0, 12)), text(roomy.relation('path').rows().slice(0, 16))]);
  }
});

test('a growth that is refused loses the batch and nothing else', () => {
  for (const engine of engines) {
    const { bytes } = paths({ rows: 16 }), db = open(paths({ rows: 16, limit: bytes }), { engine });
    db.apply(b => b.insert('edge', 'd', 'e'));
    const { report } = db, rows = text(db.relation('path').rows()), kept = db.relation('path');
    const fails = () => assert.throws(() => db.apply(b => b.insert('edge', 'x', 'y').insert('edge', 'e', 'a')), /more than the limit/);
    fails();
    fails();
    assert.equal(db.report, report);
    assert.deepEqual([text(db.relation('path').rows()), text(db.changes('path').added), db.relation('edge').size], [rows, 'de ae be ce', 5]);
    db.apply(b => b.insert('edge', 'a', 'b'));                       // known: nothing to add, and nothing left of the failed batches
    assert.deepEqual([db.report.version, db.report.rows, db.changes('path').added.length, text(kept.rows())], [2, 21, 0, rows]);
    assert.throws(() => open(paths({ rows: 8, limit: paths({ rows: 8 }).bytes }), { engine }), /more than the limit/);
  }
});

test('a module is built once, and again for each growth. After a batch that failed it is used again', () => {
  let built = 0;
  const plan = { run() { built++; } } as unknown as MidPlan, { bytes } = paths({ rows: 32 });
  const db = open(paths({ rows: 16, limit: bytes }), { engine: 'mid', plan }), add = (x: string, y: string) => db.apply(b => b.insert('edge', x, y));
  add('d', 'e');
  assert.equal(built, 1);
  add('e', 'a');                                                     // 25 paths
  assert.deepEqual([built, db.report.restarts], [2, 1]);
  assert.throws(() => add('e', 'f').apply(b => b.insert('edge', 'f', 'g').insert('edge', 'g', 'h')), /more than the limit/);    // 30 paths, then 40
  assert.deepEqual([built, db.relation('path').size], [2, 30]);
  add('a', 'c');
  add('a', 'd');
  assert.deepEqual([built, db.relation('path').size], [2, 30]);
});

test('a mistake in a batch changes nothing', () => {
  const db = open(paths()), { report } = db;
  const mistakes: [(b: Insertions) => void, RegExp][] = [
    [b => b.insert('link', 'a', 'b'), /unknown predicate link/],
    [b => b.insert('edge', 'a'), /inconsistent arity for edge/],
    [b => b.insert('path', 'x', 'y'), /cannot update derived predicate path/],
    [b => b.insert('edge', 'a', 1 as any), /expected symbol, quoted string or bigint/],
    [b => b.insert('edge', 'a', 'B'), /expected symbol, quoted string or bigint/],
    [b => (b as Batch).remove('edge', 'a', 'b'), /cannot remove from edge/],
    [() => db.apply(() => {}), /nested update/],
    [() => { throw Error('not this time'); }, /not this time/],
  ];
  for (const [mistake, why] of mistakes) {
    assert.throws(() => db.apply(b => { b.insert('edge', 'd', 'e'); mistake(b); }), why);
    assert.equal(db.report, report);
    assert.equal(db.relation('edge').size, 4);
  }
  assert.throws(() => db.relation('link'), /unknown predicate link/);
  assert.throws(() => db.changes('link'), /unknown predicate link/);
  let escaped!: Insertions;
  db.apply(b => { escaped = b; b.insert('edge', 'd', 'e').insert('edge', 'd', 'e').insert('edge', 'a', 'b'); assert.equal(db.relation('edge').size, 4); });
  assert.equal(text(db.changes('edge').added), 'de');
  assert.throws(() => escaped.insert('edge', 'x', 'y'), /batch already closed/);
});

test('pieces of a batch fit both databases, unless they remove', () => {
  const road = (from: string, to: string) => (b: Insertions) => { b.insert('edge', from, to).insert('edge', to, from); };
  const linear = open(paths()), db = datalog.open(datalog.compiler('edge(a,b). edge(b,c). edge(c,a). edge(c,d). ' + rules).get('program'));
  linear.apply(b => b.use(road('d', 'e')).insert('edge', 'e', 'f'));
  db.apply(b => b.use(road('d', 'e')).insert('edge', 'e', 'f').remove('edge', 'x', 'y'));
  linear.apply(road('f', 'g'));
  db.apply(road('f', 'g'));
  assert.deepEqual(sorted(linear.relation('path').rows()), sorted(db.relation('path').rows()));
  const types = (linear: LinearDatabase) => {
    // @ts-expect-error a batch for linear memory does not remove
    linear.apply(b => b.remove('edge', 'a', 'b'));
    // @ts-expect-error neither does a piece that is written for the other database
    linear.apply((b: Batch) => { b.remove('edge', 'a', 'b'); });
  };
  assert.equal(typeof types, 'function');
});

test('another question is an update', () => {
  const question = { name: 'path', args: ['a', null] };
  const g = withMid(withQuestion(datalog.compiler('edge(a,b). edge(b,c). edge(x,y). edge(y,z). ' + rules), question), { rows: 16 });
  const db = open(g.get('mid')), found = answersOf(question);
  assert.deepEqual(sorted(db.relation(found).rows()), sorted([['a', 'b'], ['a', 'c']]));
  db.apply(b => b.insert('question', 'x'));
  assert.deepEqual(sorted(db.changes(found).added), sorted([['x', 'y'], ['x', 'z']]));
});

test('databases of one compiled program are independent', () => {
  const lowered = paths(), [one, two] = [open(lowered), open(lowered, { engine: 'mid' })];
  one.apply(b => b.insert('edge', 'd', 'one'));
  two.apply(b => b.insert('edge', 'd', 'two').insert('edge', 'd', 'one'));
  assert.deepEqual([text(one.changes('edge').added), text(two.changes('edge').added)], ['done', 'dtwo done']);
  assert.equal(open(lowered).relation('path').size, 12);
});
