import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';

test('propagate allocation sites through copy, load and store, then retire a heap cycle', () => {
  // Both points and field participate in the same recursion. A load makes a
  // pointer available to later stores, even if both initially lack witnesses.
  const g = datalog.compiler(`
    alloc(p,box). alloc(q,value).
    copy(r,p). store(r,key,q). load(s,p,key).
    store(s,next,p). load(t,q,next).
    points(V,S) :- alloc(V,S).
    points(D,S) :- copy(D,V), points(V,S).
    field(A,F,B) :- store(X,F,Y), points(X,A), points(Y,B).
    points(D,B) :- load(D,X,F), points(X,A), field(A,F,B).
    alias(X,Y) :- points(X,A), points(Y,A).
  `);
  const db = datalog.open(g.get('program'));
  assert.deepEqual(db.relation('field').rows(), [['box','key','value'],['value','next','box']]);
  assert.equal(db.relation('alias').size, 13); // 3 box pointers and 2 value pointers
  db.apply(b => b.remove('alloc','p','box'));
  assert.equal(db.relation('field').size, 0);
  assert.deepEqual(db.relation('points').rows(), [['q','value']]);
  assert.deepEqual(db.changes('alias').removed.length, 12);
  db.apply(b => b.insert('alloc','p','box'));
  assert.equal(db.relation('alias').size, 13);
  assert.deepEqual(db.changes('points').added.length, 4);
});

test('a complete four-vertex relation consumes every recursive witness once', () => {
  const nodes = ['a','b','c','d'];
  const g = datalog.compiler('p(X,Y) :- link(X,Y). p(X,Z) :- p(X,Y), p(Y,Z).');
  const db = datalog.open(g.get('program'));
  db.apply(b => {
    for (const x of nodes) for (const y of nodes) b.insert('link', x, y);
  });
  const [stats] = db.report.components;
  assert.equal(stats.novel, 16);
  assert.equal(stats.rounds, 1);
  assert.equal(stats.attempts, 16 + 4 ** 3);
  assert.equal(db.relation('p').size, 16);
});

test('a three-way self join partitions the first new occurrence under every physical permutation', () => {
  const g = datalog.compiler('three(A,D) :- e(A,B), e(B,C), e(C,D).');
  for (const order of [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]]) {
    const strategy = datalog.strategy('order', c => order[c.atom.occurrence]);
    const db = datalog.open(g.set('strategy',strategy).get('program'));
    db.apply(b => b.insert('e','a','b').insert('e','d','a'));
    db.apply(b => b.insert('e','b','c').insert('e','c','d'));
    assert.equal(db.report.components[0].attempts, 4);
    assert.deepEqual(db.relation('three').rows().map(r => r.join('')).sort(), ['ad','ba','cb','dc']);
  }
});

test('new base tuples reach old recursive results independently of other simultaneous inserts', () => {
  const db = datalog.open(datalog.compiler(`
    live(A) :- seed(A).
    live(Y) :- live(X), link(X,Y), enabled(Y).
    seed(a). link(a,b). enabled(b).
  `).get('program'));
  db.apply(b => b.insert('link','b','c').insert('enabled','c').insert('link','c','d').insert('enabled','d'));
  assert.deepEqual(db.changes('live').added, [['c'],['d']]);
  assert.equal(db.report.components[0].attempts, 2);
  db.apply(b => b.remove('enabled','c'));
  assert.deepEqual(db.changes('live').removed, [['c'],['d']]);
});

test('an opened database retains its own plan and canonical, immutable values after edits', () => {
  const g = datalog.compiler('filtered(T) :- input(T), key(T). key("test").');
  const db = datalog.open(g.get('program'));
  const value = { text: 'test' };
  db.apply(b => b.insert('input', value));
  const first = db.changes('filtered');
  value.text = 'mutated';
  g.set('source', 'filtered(T) :- key(T). key(other).');
  assert.deepEqual(datalog.open(g.get('program')).relation('filtered').rows(), [['other']]);
  assert.deepEqual(db.relation('filtered').rows(), [[datalog.string('test')]]);
  db.apply(b => b.remove('input', datalog.string('test')));
  assert.equal(db.relation('filtered').size, 0);
  assert.ok(Object.isFrozen(first.added[0][0]));
  assert.deepEqual(first.added, [[datalog.string('test')]]);
});
