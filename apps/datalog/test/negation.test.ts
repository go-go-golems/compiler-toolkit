import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';
import type { Operand, Plan, Row } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import { matches } from './updates.ts';

const compile = (source: string) => datalog.compiler(source, s => s.input('c', 1).input('f', 1).input('w', 3));
const describe = ({ rule, phase, absent, steps }: Plan) => {
  const goal = (name: string, args: readonly Operand[]) => `${name}(${args.map(x => typeof x === 'number' ? rule.variables[x] : x)})`;
  const not = (atoms: Plan['absent']) => atoms.map(a => ` not ${goal(a.predicate.name, a.args)}`).join('');
  return phase + ':' + not(absent) + steps.map(s => ` ${s.view} ${goal(s.atom.predicate.name, s.atom.args)}${not(s.absent)}`).join('');
};

test('a negated goal needs its variables from other goals, and a relation that is finished before', () => {
  const refused: [string, string][] = [
    ['not p(X) :- f(X).', 'a head cannot be negated at offset 4'],
    ['not p(a).', 'a head cannot be negated at offset 4'],
    ['p(X) :- not f(X).', 'X occurs only under not, in a rule of p: another goal must give it a value'],
    ['p(X) :- f(X), not w(X, Y, 1).', 'Y occurs only under not, in a rule of p: another goal must give it a value'],
    ['p(X) :- not c(X), not f(X).', 'X occurs only under not, in a rule of p: another goal must give it a value'],
    ['win(X) :- w(X, Y, C), not win(Y).', 'win depends on its own negation, through not win'],
    ['p(X) :- f(X), not q(X). q(X) :- r(X). r(X) :- p(X).', 'p depends on its own negation, through not q'],
  ];
  for (const [source, message] of refused) assert.throws(() => compile(source).get('program'), { message }, source);
  const accepted = ['p(X) :- f(X), not c(X).', 'p(X) :- not c(X), f(X).', 'p(yes) :- not c(a).', 'p(X) :- f(X), not w(X, X, 1).', 'p(X) :- f(X), not q(X). q(X) :- c(X), q(X).'];
  for (const source of accepted) compile(source).get('program');
  // `not` is a word of the language only before a name
  assert.deepEqual(compile('p(X) :- not(X), f(not).').get('bound').rules[0].body.map(a => [a.predicate.name, a.negated]), [['not', false], ['f', false]]);
});

test('a negated goal is a test behind the first step that knows its variables, and never the new rows', () => {
  const plans = (source: string) => compile(source).get('plans').flatMap(s => s.variants).map(describe);
  assert.deepEqual(plans('p(X, Z) :- not c(a), not c(X), w(X, Y, Z), not f(Z), f(Y), not w(Z, Y, X).'), [
    'seed: not c(a) current w(X,Y,Z) not c(X) not f(Z) not w(Z,Y,X) current f(Y)',
    'insert: not c(a) delta w(X,Y,Z) not c(X) not f(Z) not w(Z,Y,X) current f(Y)',
    'insert: not c(a) delta f(Y) old w(X,Y,Z) not c(X) not f(Z) not w(Z,Y,X)',
  ]);
  assert.deepEqual(plans('p(yes) :- not c(a), not f(a).'), ['seed: not c(a) not f(a)']);
  assert.deepEqual(plans('p(X) :- f(X). p(Y) :- p(X), w(X, Y, C), not c(Y).').slice(2), [
    'round: delta p(X) current w(X,Y,C) not c(Y)', 'insert: delta w(X,Y,C) not c(Y) current p(X)',
  ]);
});

test('a group names what it negates, and occurrences are places in the text', () => {
  const g = compile('p(X) :- not c(X), f(X), not f(b). q(X) :- p(X), not c(X).'), [p, q] = g.get('components').filter(c => c.rules.length);
  const names = (xs: readonly { name: string }[]) => xs.map(x => x.name).sort();
  assert.deepEqual([names(p.dependencies), names(p.negated), names(q.dependencies), names(q.negated)], [['c', 'f'], ['c', 'f'], ['c', 'p'], ['c']]);
  assert.deepEqual(p.rules[0].body.map(a => [a.predicate.name, a.occurrence, a.negated]), [['c', 0, true], ['f', 1, false], ['f', 2, true]]);
  const text = g.get('source'), [first] = p.rules[0].body;
  assert.equal(text.slice(first.start, first.end), 'not c(X)');
});

const alone = 'node(a). node(b). node(c). edge(a,b). start(a). reach(X) :- start(X). reach(Y) :- reach(X), edge(X,Y). alone(X) :- node(X), not reach(X). any(yes) :- alone(X).';
const databases = (source: string) => {
  const g = withMid(compile(source), { rows: 16 });
  return [datalog.open(g.get('program')), open(g.get('mid')), open(g.get('mid'), { engine: 'mid' })];
};
const text = (rows: readonly Row[]) => rows.map(r => r.join('')).sort().join(' ');

test('an insertion removes rows, and a group that finds its old rows again wakes nobody', () => {
  for (const db of databases(alone)) {
    const said = () => ['reach', 'alone', 'any'].map(n => { const { added, removed } = db.changes(n); return `${text(added)}-${text(removed)}`; });
    assert.equal(text(db.relation('alone').rows()), 'c');
    db.apply(b => b.insert('node', 'd'));                            // more rows for a plain goal: as before
    assert.deepEqual(said(), ['-', 'd-', '-']);
    db.apply(b => b.insert('edge', 'b', 'c'));
    assert.deepEqual(said(), ['c-', '-c', '-']);
    db.apply(b => b.insert('edge', 'c', 'd'));
    assert.deepEqual(said(), ['d-', '-d', '-yes']);
    db.apply(b => b.insert('edge', 'd', 'a'));                       // `reach` has no new row
    assert.deepEqual(said(), ['-', '-', '-']);
  }
});

test('the work of an update of negated relations: what starts again, and what does not run', () => {
  const db = datalog.open(compile(alone).get('program')), modes = () => db.report.components.map(c => `${c.predicates} ${c.mode} ${c.attempts}`);
  db.apply(b => b.insert('node', 'd'));
  assert.deepEqual(modes(), ['alone insert 1', 'any insert 1']);
  db.apply(b => b.insert('edge', 'b', 'c'));
  assert.deepEqual(modes(), ['reach insert 1', 'alone rebuild 1', 'any rebuild 1']);
  db.apply(b => b.insert('edge', 'c', 'a'));
  assert.deepEqual(modes(), ['reach insert 1']);                     // a match, but no row
  db.apply(b => b.insert('node', 'a'));
  assert.deepEqual(modes(), []);
  // The same in linear memory, where only the matches can be seen: none in `alone` and `any` when nothing they read has changed.
  const count = matches(withMid(compile(alone), { rows: 16 }).get('mid')), edge = (...row: string[]) => ({ name: 'edge', row });
  assert.deepEqual([compile(alone).get('bound').facts.map(f => ({ name: f.predicate.name, row: f.row })), [{ name: 'node', row: ['d'] }], [edge('b', 'c')], [edge('c', 'a')]].map(count), [4, 2, 3, 1]);
});

test('a negated relation loses a row, by an insertion', () => {
  for (const db of databases('f(a). f(b). p(X) :- f(X), not c(X). q(X) :- f(X), not p(X).')) {
    db.apply(b => b.insert('c', 'a'));
    assert.deepEqual([text(db.relation('p').rows()), text(db.relation('q').rows()), text(db.changes('p').removed), text(db.changes('q').added)], ['b', 'a', 'a', 'a']);
  }
});

test('a rule with nothing but negated goals holds until one of them is found', () => {
  for (const db of databases('quiet(yes) :- not c(on), not f(on). calm(X) :- quiet(X).')) {
    assert.equal(text(db.relation('calm').rows()), 'yes');
    db.apply(b => b.insert('c', 'off'));
    assert.deepEqual(db.changes('calm').removed, []);
    db.apply(b => b.insert('c', 'on'));
    assert.deepEqual(text(db.changes('calm').removed), 'yes');
  }
});

test('all relations of a group start again, also if one of them was empty', () => {
  for (const db of databases('f(b). w(a,a,1). p(X) :- q(X), p(X). p(X) :- w(X, Y, Z), not c(X). q(X) :- p(X), f(X). r(X) :- p(X).')) {
    assert.deepEqual([text(db.relation('r').rows()), db.relation('q').size], ['a', 0]);
    db.apply(b => b.insert('c', 'a'));
    assert.deepEqual([text(db.relation('r').rows()), text(db.changes('r').removed)], ['', 'a']);
  }
});
