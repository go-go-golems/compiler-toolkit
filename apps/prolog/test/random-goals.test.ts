import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readProgram } from '../src/index.ts';
import { CHECKS } from './conform.ts';
import { compareGoals, expected, found, written } from './random.ts';
import { smaller } from './smaller.ts';

// WebAssembly and machine code. In the second run of `npm test`, the interpreter.
for (const [engine, seed, count, options] of CHECKS ? [['mid', 1, 10, { collect: true }]] as const : [['wasm', 2, 20, {}], ['native', 3, 10, {}]] as const)
  test(`${count} random programs with goals that are terms on ${engine}: all answers in order, and the error`, () => {
    const { compared, answers, errors, skipped } = compareGoals(engine, seed, count, options);
    assert.ok(compared > .9 * count && answers > .6 * count && errors > .05 * count, JSON.stringify({ compared, answers, errors, skipped }));
  });

test('a failing program is made small', () => {
  const { clauses } = readProgram(`p(1). p(2). p(3).
    q(X, Y) :- p(X), r(Y, [X, a|_]), \\+ ( X = 2, s(Y) ), t(f(X, g(Y))).
    r(Y, L) :- L = [_|_], ( p(Y), Y > 1, ! ; s(Y) ).
    s(b) :- p(_), call(( p(_), p(_) )).
    t(_) :- once(p(_)). t(X) :- s(X).`), goals = readProgram('goal :- q(X, Y), p(Z).').clauses[0].body;
  const least = smaller({ clauses, goals }, p => {        // the "failure": some clause still has a cut inside a choice, and there is an answer
    const run = expected(p);
    return typeof run !== 'string' && run.length > 0 && !run[0].startsWith('error') && / ;.*!|!.* ;|!;|;!/.test(written(p));
  });
  assert.equal(least.clauses.length, 1, written(least));
  assert.ok(written(least).length < 40, written(least));
  assert.deepEqual(found([least], 'wasm', {}, false), [expected(least)]);
});
