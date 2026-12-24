// Cases that random programs do not reach, or not often: refusals, failures in the middle of a batch, large integers,
// exact tests of best values, groups in which one relation is empty. Prints the messages for the guide.
// From the repository root: node --conditions=ctk-source <this file>
import assert from 'node:assert/strict';
import { datalog } from './prototype/index.ts';
import type { Row, Value } from './prototype/index.ts';
import { answersOf, withQuestion } from './prototype/demand.ts';
import { open, withMid } from './prototype/mid.ts';

const inputs = (s: any) => s.input('c', 1).input('f', 1).input('w', 3);
const graph = (text: string, rows = 64) => withMid(datalog.compiler(text, inputs), { rows });
const both = (text: string, rows?: number) => { const g = graph(text, rows); return [datalog.open(g.get('program')), open(g.get('mid')), open(g.get('mid'), { engine: 'mid' })]; };
const text = (rows: readonly Row[]) => rows.map(r => r.map(v => typeof v === 'object' ? JSON.stringify(v.text) : v).join()).sort().join(' ');
const message = (f: () => unknown) => { try { f(); } catch (e) { return (e as Error).message; } return 'accepted'; };

console.log('refused by the compiler');
for (const source of [
  'not p(a).', 'not p(X) :- f(X).', 'p(X) :- not f(X).', 'p(X) :- f(X), not w(X, Y, Z).', 'win(X) :- w(X, Y, C), not win(Y).',
  'p(min(C), X) :- w(X, Y, C).', 'p(X) :- w(X, Y, min(C)).', 'p(a, min(1)).', 'p(X, min(C)) :- w(X, Y, C). p(X, C) :- w(X, Y, C).', 'p(X, min(C)) :- w(X, Y, C). p(X, max(C)) :- w(X, Y, C).',
  'p(X, min(none)) :- f(X).', 'p(X, min(C)) :- w(X, Y, C). q(X) :- p(X, C), q(X). p(X, min(C)) :- q(X), p(X, C), w(X, Y, C).',
  'p(X, min(C)) :- w(X, Y, C). p(X, min(C)) :- p(X, 3), w(X, Y, C).', 'p(X, min(C)) :- w(X, Y, C). q(C) :- p(X, C). p(X, min(C)) :- q(X), w(X, Y, C).', 'p(X, min(C)) :- w(X, Y, C). p(X, min(C)) :- q(X, C). q(X, max(C)) :- p(X, C).',
]) { const why = message(() => graph(source).get('program')); assert.notEqual(why, 'accepted', source); console.log(`  ${source}\n    ${why}`); }
console.log('accepted');
for (const [source, name, want] of [
  ['not(a). p(X) :- not(X).', 'p', 'a'], ['f(a). p(yes) :- not c(a).', 'p', 'yes'], ['f(a). f(b). c(b). p(X) :- not c(X), f(X).', 'p', 'a'],
  ['min(a). max(X) :- min(X).', 'max', 'a'], ['w(a,b,3). w(a,c,5). p(X, max(C + C)) :- w(X, Y, C).', 'p', 'a,10'], ['w(a,b,3). p(X, min(C+1)) :- w(X, Y, C).', 'p', 'a,4'], ['w(a,b,3). p(X, min(C + -1)) :- w(X, Y, C).', 'p', 'a,2'],
] as const) for (const db of both(source)) assert.equal(text(db.relation(name).rows()), want, source);
console.log('  7 programs, 3 engines');

console.log('a negated best relation is tested for exactly the row');
for (const db of both('d(b,3). d(b,7). e(b,2). e(b,3). e(b,5). dist(X, min(C)) :- d(X, C). other(X, C) :- e(X, C), not dist(X, C).')) assert.equal(text(db.relation('other').rows()), 'b,2 b,5');
console.log('  other(b,2) other(b,5)');

console.log('a group starts again, and a relation of it was empty');
for (const db of both('g(a). p(X) :- q(X), p(X). p(X) :- g(X), not c(X). q(X) :- p(X), f(X). r(X) :- p(X).')) {
  db.apply(b => b.insert('c', 'a'));
  assert.equal(text(db.relation('r').rows()), '');
}
console.log('two values that improve each other, each behind a goal whose value is ignored; then with a value that stays in each sum');
for (const db of ['db', 'linear'] as const) for (const source of ['m(X,min(V + -1)) :- m(X,W), n(X,V). n(X,min(V + -1)) :- n(X,W), m(X,V).', 'k(X,min(C)) :- s(X,C). k(X,min(5)) :- m(X,C). m(X,min(S + V + -1)) :- m(X,W), k(X,S), n(X,V). n(X,min(S + V + -1)) :- n(X,W), k(X,S), m(X,V).']) {
  const g = graph('s(a,0). m(X,min(C)) :- s(X,C). n(X,min(C)) :- s(X,C). ' + source, 4096);
  const why = message(() => db === 'db' ? datalog.open(g.get('program')) : open(g.get('mid')));
  assert.match(why, /without end/);
  console.log(`  ${db}: ${why}`);
}

const rules = 'dist(a, min(0)) :- f(a). dist(Y, min(C + W)) :- dist(X, C), w(X, Y, W). far(X) :- dist(X, C). none(X) :- f(X), not far(X).';
console.log('a batch that fails changes nothing, and the next one is right');
for (const [what, ...rows] of [
  ['a symbol in a sum', ['b', 'c', 'x']], ['a quoted string', ['b', 'c', { text: 'x' }]], ['an integer that does not fit', ['b', 'c', 2n ** 40n]], ['a sum that does not fit', ['b', 'c', 2n ** 29n], ['c', 'd', 2n ** 29n]],
  ['a circle', ['b', 'c', 1n], ['c', 'b', -2n]],
] as [string, ...Value[][]][]) for (const [k, db] of both(rules, 8).entries()) {
  db.apply(b => b.insert('f', 'a').insert('f', 'c').insert('w', 'a', 'b', 1n));
  const before = ['dist', 'far', 'none', 'w'].map(n => text(db.relation(n).rows())), snapshot = db.relation('dist');
  const why = message(() => db.apply(b => { for (const row of rows) b.insert('w', ...row); }));
  if (k < 2) console.log(`  ${what}, ${k ? 'linear memory' : 'database'}: ${why}`);
  if (k || !/fit/.test(what)) assert.deepEqual([why === 'accepted', ['dist', 'far', 'none', 'w'].map(n => text(db.relation(n).rows())), db.report.version], [false, before, 1]);
  else { assert.equal(why, 'accepted'); continue; }
  db.apply(b => b.insert('w', 'b', 'c', 4n));
  assert.deepEqual([text(db.relation('dist').rows()), text(db.relation('none').rows()), text(db.changes('none').removed), text(snapshot.rows())], ['a,0 b,1 c,5', '', 'c', 'a,0 b,1']);
}
for (const db of both('up(X) :- f(X), not c(X). sum(X, min(W + 1)) :- up(X), w(X, Y, W).')) {
  db.apply(b => b.insert('f', 'a').insert('f', 'b').insert('w', 'a', 'a', 1n));
  const state = () => ['c', 'w', 'up', 'sum'].map(n => [db.relation(n), db.changes(n).added, db.changes(n).removed].map(x => text(Array.isArray(x) ? x : (x as any).rows()))), before = state();
  // `up` has started again, and then `sum` fails.
  assert.match(message(() => db.apply(b => b.insert('c', 'b').insert('w', 'a', 'b', 'x'))), /x is none/);
  assert.deepEqual(state(), before);
  db.apply(b => b.insert('c', 'b'));
  assert.deepEqual([text(db.relation('up').rows()), text(db.changes('up').removed)], ['a', 'b']);
}
console.log('an integer that does not fit can be a name');
for (const db of both('id(5000000000). id(5000000001). p(X) :- id(X), not other(X). other(5000000000) :- id(5000000000).')) assert.equal(text(db.relation('p').rows()), '5000000001');
console.log('  ' + message(() => graph('p(X, min(C + 5000000000)) :- w(X, Y, C).').get('mid')));

for (const [k, db] of both('p(X, min(C + D)) :- w(X, C, D). q(X, max(C + D)) :- w(X, C, D).').entries()) {
  const M = 2n ** 30n - 1n;
  db.apply(b => b.insert('w', 'a', M, 0n).insert('w', 'b', -M, -1n).insert('w', 'c', M, -M - 1n).insert('w', 'd', -M - 1n, M));
  for (const p of ['p', 'q']) assert.equal(text(db.relation(p).rows()), `a,${M} b,${-M - 1n} c,-1 d,-1`);
  for (const row of [[M, 1n], [-M - 1n, -1n], [M, M], [M + 1n, 0n], [-M - 2n, 0n], [M + 1n, -1n]] as const) if (k) assert.match(message(() => db.apply(b => b.insert('w', 'e', ...row))), /too large/);
}
console.log('a negated relation loses a row, by an insertion');
for (const db of both('f(a). f(b). p(X) :- f(X), not c(X). q(X) :- f(X), not p(X).')) {
  db.apply(b => b.insert('c', 'a'));
  assert.deepEqual([text(db.relation('p').rows()), text(db.relation('q').rows())], ['b', 'a']);
}
{ const question = { name: 'q', args: ['a'] }, g = withQuestion(datalog.compiler('f(a). f(b). c(a). p(X) :- f(X), not c(X). q(X) :- f(X), not p(X).', inputs), question); assert.equal(text(datalog.open(g.get('program')).relation(answersOf(question)).rows()), 'a'); }
console.log('questions about best values and negated relations');
const base = 's(a,0). w(a,b,7). w(a,c,1). w(c,b,2). w(b,d,1). near(X, min(C)) :- s(X, C). near(Y, min(C + W)) :- near(X, C), w(X, Y, W). off(X, Y) :- w(X, Y, C), not near(Y, 3). two(X, Z) :- off(X, Y), off(Y, Z).';
for (const [name, args, want] of [['near', ['b', null], 'b,3'], ['near', ['b', 7n], ''], ['near', [null, null], 'a,0 b,3 c,1 d,4'], ['off', ['a', null], 'a,c'], ['two', ['a', null], ''], ['off', ['b', null], 'b,d']] as [string, (Value | null)[], string][]) {
  const question = { name, args }, g = withMid(withQuestion(datalog.compiler(base, inputs), question), { rows: 64 });
  for (const db of [datalog.open(g.get('program')), open(g.get('mid'))]) assert.equal(text(db.relation(answersOf(question)).rows().filter(r => r.every((x, i) => args[i] === null || args[i] === x))), want, name + args);
}
console.log('all as expected');
