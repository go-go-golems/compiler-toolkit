import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';
import { Constants, LEAST, MOST } from '../src/constants.ts';

const compile = (source: string) => datalog.compiler(source, s => s.input('c', 1).input('f', 1).input('w', 3));

test('min and max keep the last column of a head, and take integers', () => {
  const p = 'p(X, min(C)) :- w(X, Y, C). ', refused: [string, string][] = [
    ['p(min(C), X) :- w(X, Y, C).', 'min(…) must be the last column at offset 10'],
    ['p(X) :- w(X, Y, min(C)).', 'min(…) belongs in the head of a rule at offset 19'],
    ['p(a, max(1)).', 'a fact has no max(…) at offset 12'],
    [p + 'p(X, C) :- w(X, Y, C).', 'the rules of p disagree about its last column: min(…) and a plain column'],
    [p + 'p(X, max(C)) :- w(X, Y, C).', 'the rules of p disagree about its last column: min(…) and max(…)'],
    [p + 'q(X) :- p(X).', 'inconsistent arity for p'],
    ['p(X, min(none)) :- f(X).', 'p: min needs integers, and none is none'],
    ['p(X, max(C + "1")) :- w(X, Y, C).', 'p: max needs integers, and "1" is none'],
    ['p(X, min(C + D)) :- w(X, Y, C).', 'unbound head variable D'],
  ];
  for (const [source, message] of refused) assert.throws(() => compile(source).get('program'), { message }, source);
  const sum = (head: string) => { const { sum, variables } = compile(`p(X, ${head}) :- w(X, Y, C).`).get('bound').rules[0]; return sum!.of.map(x => typeof x === 'number' ? variables[x] : x); };
  assert.deepEqual([sum('min(C)'), sum('max(C + C)'), sum('min(C+1)'), sum('min(C + -1)'), sum('min(-1 + C + 2)'), sum('min(7)')], [['C'], ['C', 'C'], ['C', 1n], ['C', -1n], [-1n, 'C', 2n], [7n]]);
  // `min` and `max` are words of the language only before a parenthesis in a head
  assert.deepEqual(compile('min(a). max(min) :- min(X).').get('bound').predicates.map(p => [p.name, p.best]), [['c', undefined], ['f', undefined], ['w', undefined], ['min', undefined], ['max', undefined]]);
  assert.deepEqual(compile('p(max(C)) :- w(X, Y, C).').get('bound').predicates.at(-1), { id: 3, name: 'p', arity: 1, input: false, best: 'max' });
});

test('while a best value can still change, a rule may only add to it, for the same kind of best value', () => {
  const p = 'p(X, min(C)) :- w(X, Y, C). ', refused: [string, string][] = [
    [p + 'p(X, min(C)) :- p(X, 3), w(X, Y, C).', 'a rule of p asks for one exact value, while the min of p can still change'],
    [p + 'p(Y, min(C)) :- p(X, C), w(X, Y, C).', 'a rule of p uses the value to find other rows, while the min of p can still change'],
    [p + 'p(X, min(D)) :- p(C, C), w(X, Y, D).', 'a rule of p uses the value to find other rows, while the min of p can still change'],
    [p + 'q(C) :- p(X, C). p(X, min(C)) :- q(X), w(X, Y, C).', 'a rule of q keeps the value, while the min of p can still change'],
    [p + 'p(X, min(C)) :- q(X, C). q(X, max(C)) :- p(X, C).', 'a rule of p takes the min of the value, while the max of q can still change'],
    ['p(X, min(D)) :- w(X, Y, D), not p(X, D).', 'p depends on its own negation, through not p'],
  ];
  for (const [source, message] of refused) assert.throws(() => compile(source).get('program'), { message }, source);
  const improves = (source: string) => compile(source).get('components').find(c => c.predicates.some(q => q.name === 'p'))!.improves;
  const accepted: [string, boolean][] = [
    [p, false],
    ['p(X, min(C + 1)) :- w(X, Y, C).', false],                      // adds, but not to its own group
    [p + 'p(Y, min(D)) :- p(X, D), w(X, Y, C).', false],             // the smallest that can be reached
    [p + 'p(Y, min(D + C)) :- p(X, D), w(X, Y, C).', true],
    [p + 'p(Y, min(C + 1)) :- p(X, D), w(X, Y, C).', false],         // whatever the value is
    [p + 'p(X, min(D + 1)) :- q(X, D). q(X, min(D)) :- p(X, D).', true],
    // when p is finished, everything is allowed
    [p + 'a(X) :- p(X, 3). b(Y) :- p(X, C), w(C, Y, C). d(C) :- p(X, C). e(X, max(C)) :- p(X, C). g(X) :- w(X, Y, C), not p(X, C).', false],
  ];
  for (const [source, want] of accepted) assert.equal(improves(source), want, source);
});

test('a plan names the goals whose value goes into the best value of the same group', () => {
  const [{ variants }] = compile('p(X, min(C)) :- w(X, Y, C). p(X, min(C + D)) :- p(X, C), p(Y, D), p(Y, E), w(X, Y, 1).').get('plans');
  assert.deepEqual(variants.map(v => [v.phase, v.pivot?.occurrence, v.passes.map(a => a.occurrence)]), [
    ['seed', undefined, []], ['insert', 0, []],
    ['round', 0, [0]], ['round', 1, [1]], ['round', 2, [0, 1]], ['insert', 3, []],
  ]);
});

test('words: odd ones for the integers that fit, in their order, and even ones for everything else', () => {
  const values = [LEAST, -2n, -1n, 0n, 1n, MOST], constants = new Constants(), words = values.map(v => constants.word(v));
  assert.deepEqual(words, [-(2 ** 31) + 1, -3, -1, 1, 3, 2 ** 31 - 1]);
  assert.deepEqual(constants.values(), []);
  const others = [LEAST - 1n, MOST + 1n, 'a', { text: 'a' }, { text: '1' }, 2n ** 64n], more = others.map(v => constants.word(v));
  assert.deepEqual([more, constants.values()], [[0, 2, 4, 6, 8, 10], others]);
  assert.deepEqual([...words, ...more].map(w => constants.value(w)), [...values, ...others]);
  assert.deepEqual(others.map(v => new Constants(constants.values()).word(v)), more);
});
