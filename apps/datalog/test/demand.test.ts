import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answersOf, withQuestion } from '../src/demand.ts';
import type { Question } from '../src/demand.ts';
import { datalog } from '../src/index.ts';
import type { Value } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import { questions } from './updates.ts';

const paths = `edge(a,b). edge(b,c). edge(c,d). edge(x,y). edge(y,z).
  path(X,Y) :- edge(X,Y).
  path(X,Z) :- path(X,Y), edge(Y,Z).`;

test('only paths from the given node are found, and another question is an update', () => {
  const question: Question = { name: 'path', args: ['a', null] };
  const g = withQuestion(datalog.compiler(paths), question), db = datalog.open(g.get('program')), found = answersOf(question);
  assert.deepEqual(db.relation(found).rows(), [['a', 'b'], ['a', 'c'], ['a', 'd']]);
  assert.equal(datalog.open(datalog.compiler(paths).get('program')).relation('path').size, 9);
  db.apply(b => b.insert('question', 'x'));
  assert.deepEqual(db.changes(found).added, [['x', 'y'], ['x', 'z']]);
  assert.ok(db.report.components.every(c => c.mode === 'insert'));
});

test('a new question leaves the parsed and bound program alone', () => {
  const g = withQuestion(datalog.compiler(paths), { name: 'path', args: ['a', null] });
  g.get('program');
  g.set('question', { name: 'path', args: [null, 'd'] }).get('program');
  assert.deepEqual([g.runs('syntax'), g.runs('bound'), g.runs('asked')], [1, 1, 2]);
});

test('a question that cannot be asked is refused', () => {
  const ask = (source: string, question: Question) => () => withQuestion(datalog.compiler(source), question).get('program');
  assert.throws(ask(paths, { name: 'path', args: ['a'] }), /unknown predicate path\/1/);
  assert.throws(ask(paths, { name: 'path', args: [1 as any, null] }), /expected symbol, quoted string or bigint/);
  assert.throws(ask('question(a). p(X) :- question(X).', { name: 'p', args: [null] }), /another name/);
});

test('negated relations stay whole, with everything that they are computed from', () => {
  const source = `node(a). node(b). node(c). node(d). edge(a,b). edge(b,c). edge(c,d). closed(X) :- shut(X). closed(Y) :- closed(X), edge(X,Y). shut(c).
    path(X,Y) :- edge(X,Y), not closed(Y). path(X,Z) :- path(X,Y), edge(Y,Z), not closed(Z). apart(X,Y) :- node(X), node(Y), not path(X,Y).`;
  const names = (question: Question) => withQuestion(datalog.compiler(source), question).get('asked').predicates.filter(p => !p.input).map(p => p.name).sort();
  assert.deepEqual(names({ name: 'path', args: ['a', null] }), ['ask path bf', 'closed', 'path bf']);
  assert.deepEqual(names({ name: 'apart', args: ['a', null] }), ['apart bf', 'ask apart bf', 'closed', 'path']);
  const question: Question = { name: 'apart', args: ['a', null] }, db = datalog.open(withQuestion(datalog.compiler(source), question).get('program'));
  assert.deepEqual(db.relation(answersOf(question)).rows().map(r => r[1]).sort(), ['a', 'c', 'd']);
  db.apply(b => b.insert('edge', 'b', 'a'));
  assert.deepEqual(db.changes(answersOf(question)).removed, [['a', 'a']]);
});

test('a question about a negated relation, or with a negated goal that waits for a value', () => {
  // `out` needs all of `in`, and `in` all of `base`
  const deep: Question = { name: 'out', args: [null] };
  assert.deepEqual(datalog.open(withQuestion(datalog.compiler('f(a). f(b). g(a). base(X) :- g(X). in(X) :- base(X). out(X) :- f(X), not in(X).'), deep).get('program')).relation(answersOf(deep)).rows(), [['b']]);
  const source = 'f(a). f(b). g(a,b). g(b,b). c(a). p(X) :- f(X), not c(X). q(X) :- f(X), not p(X). r(X,Y) :- not p(Y), s(X), g(X,Y). s(X) :- f(X), not c(X). s(X) :- f(X).';
  for (const [name, args, want] of [['q', ['a'], 'a'], ['p', [null], 'b'], ['r', ['a', null], ''], ['r', [null, null], '']] as const) {
    const question: Question = { name, args }, db = datalog.open(withQuestion(datalog.compiler(source), question).get('program'));
    assert.equal(db.relation(answersOf(question)).rows().filter(row => row.every((x, i) => args[i] === null || args[i] === x)).join(' '), want, name + args);
  }
});

test('best values stay whole, and the rules that read them ask only for what they need', () => {
  const source = `s(a,0). w(a,b,7). w(a,c,1). w(c,b,2). w(b,d,1). near(X, min(C)) :- s(X, C). near(Y, min(C + W)) :- near(X, C), w(X, Y, W).
    off(X, Y) :- w(X, Y, C), not near(Y, 3). two(X, Z) :- off(X, Y), off(Y, Z). after(X, Y, C) :- near(X, C), w(X, Y, 2).`;
  for (const [name, args, whole, want] of [
    ['near', ['b', null], ['near'], 'b3'], ['near', ['b', 7n], ['near'], ''], ['near', [null, null], ['near'], 'a0 b3 c1 d4'], ['off', ['a', null], ['near'], 'ac'],
    ['two', ['a', null], ['near'], ''], ['two', ['c', null], ['near'], ''], ['off', ['b', null], ['near'], 'bd'], ['after', [null, 'b', null], ['near'], 'cb1'],
  ] as [string, (Value | null)[], string[], string][]) {
    const question = { name, args }, g = withMid(withQuestion(datalog.compiler(source), question), { rows: 64 }), asked = g.get('asked').predicates.filter(p => !p.input);
    assert.deepEqual([asked.filter(p => p.aggregate).map(p => p.name), asked.filter(p => !/ /.test(p.name)).map(p => p.name)], [whole, whole]);
    for (const db of [datalog.open(g.get('program')), open(g.get('mid'))]) {
      const rows = db.relation(answersOf(question)).rows().filter(r => r.every((x, i) => args[i] === null || args[i] === x));
      assert.equal(rows.map(r => r.join('')).sort().join(' '), want, name + args);
    }
  }
});

test('random programs, questions and batches: the answers are those of the full evaluation', () => {
  for (const [seed, features] of [[11, {}], [12, { not: true }], [13, { not: true, best: true }], [14, { not: true, best: true, sums: true }]] as const) {
    const { asked, answered } = questions(seed, 250, features);
    assert.ok(asked > 450 && answered > 150, `${asked} asked, ${answered} with answers`);
  }
});
