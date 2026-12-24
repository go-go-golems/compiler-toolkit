import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';
import type { Operand, Plan } from '../src/index.ts';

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
