import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answersOf, withQuestion } from '../src/demand.ts';
import type { Question } from '../src/demand.ts';
import { datalog } from '../src/index.ts';
import { tupleKey } from '../src/relation.ts';
import { random } from './random.ts';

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

test('random programs and questions: the answers are those of the full evaluation', () => {
  const r = random(11);
  for (let i = 0; i < 300; i++) {
    const { source, relations, constants } = r.program(), name = r.pick(['p', 'q', 's', 'p', 'q', 's', 'e', 'f', 'g']);
    const question = { name, args: r.list(relations[name].arity, () => r.next() < .6 ? r.pick(constants) : null) };
    const fits = (row: readonly unknown[]) => row.every((x, k) => question.args[k] === null || question.args[k] === x);
    const rows = (program: Parameters<typeof datalog.open>[0], name: string) => datalog.open(program).relation(name).rows().filter(fits).map(tupleKey).sort();
    const all = rows(datalog.compiler(source).get('program'), name);
    const asked = rows(withQuestion(datalog.compiler(source), question).get('program'), answersOf(question));
    assert.deepEqual(asked, all, JSON.stringify(question) + '\n' + source);
  }
});
