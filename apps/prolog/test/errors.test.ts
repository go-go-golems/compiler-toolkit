// Errors: how a program ends with one, how it catches one, and what stands outside of the heap meanwhile. And terms that are hard to read back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, engines, optimize, prolog, solutions, Uncaught, writeq } from '../src/index.ts';
import type { Options, Term } from '../src/index.ts';
import { watched } from './collector.ts';
import { agree, ask, large } from './conform.ts';
import { text } from './reference.ts';

const run = (program: string, goal: string, engine = 'wasm', options: Options = {}) => { const c = prolog.open(program, { compile: { ...large, ...options } }).compile(goal); return { c, e: engines[engine](c.program, c.at.end) }; };

test('throw/1 ends the run with 2 from any depth, and the engine can begin again', () => {
  const program = 'p(1).\np(2).\np(3).\ndeep(0, X) :- throw(found(X, Y, [Y])).\ndeep(N, X) :- N > 0, M is N - 1, deep(M, X), true.';
  for (const engine of ['mid', 'wasm', 'native']) for (const options of [{}, { heapTop: 'global' }] as Options[]) {
    const { c, e } = run(program, 'p(X), ( X > 1 -> deep(1000, X) ; true )', engine, options);
    try {
      assert.deepEqual([e.start(), e.redo(), e.redo(), e.redo(), e.start()], [1, 2, 0, 0, 1], engine);
      assert.throws(() => answers(c, e), (x: unknown) => x instanceof Uncaught && text([x.term]) === 'found(2,_0,[_0])' && x.found.map(text).join() === '1');
      const values = solutions(c, e);
      assert.equal(text(values.next().value!), '1');
      assert.throws(() => values.next(), Uncaught);
      assert.equal(answers(c, e, 1).length, 1);           // nobody asks for the answer behind the first
    } finally { e.close(); }
  }
});

test('the outcomes of throw/1', () => {
  for (const [program, goal, want] of [['', 'X = 1 ; throw(a) ; X = 2', 'X = 1 ; error a'], ['', 'throw(X)', 'error instantiation_error'], ['p :- throw(p), q.\nq.', '( p ; true )', 'error p'], ['p(1).', '\\+ p(2), throw(e(1))', 'error e(1)']])
    assert.equal(ask(program, goal).got, want);
});

test('a long list and a deep term are read back, and a term that contains itself is an error', () => {
  const program = 'list(0, []).\nlist(N, [N|L]) :- N > 0, M is N - 1, list(M, L).\ndeep(0, z).\ndeep(N, s(X, N)) :- N > 0, M is N - 1, deep(M, X).';
  const options = { heapBytes: 1 << 24, envBytes: 1 << 24 }, list = run(program, 'list(200000, L)', 'wasm', options), deep = run(program, 'deep(200000, L)', 'wasm', options);
  let [[t]] = answers(list.c, list.e, 1), n = 0;
  for (; t.type === 'cmp'; t = t.args[1]) n++;
  assert.equal(n, 200000);
  [[t]] = answers(deep.c, deep.e, 1);
  for (n = 0; t.type === 'cmp'; t = t.args[0]) n++;
  assert.equal(n, 200000);
  for (const goal of ['X = f(X)', 'X = [a|X]', 'X = f(1, g(Y, X), Y)', 'X = f(Y), Y = [X]']) {
    const { c, e } = run('', goal);
    assert.throws(() => answers(c, e), /contains itself/, goal);
  }
  const { c, e } = run('', 'X = f(Y, Y), Y = g(Z, Z)');    // the same term twice is no circle
  assert.equal(text(answers(c, e)[0].slice(0, 1)), 'f(g(_0,_0),g(_0,_0))');
});

const M = `m(1).  m(2).  m(3).  n.  same(X, X).
  late(X) :- X > 1, throw(late(X)).
  k(X) :- X > 1, !.  k(_).
  big(X, R) :- X > 0, !, R = big.  big(_, small).
  down(0) :- throw(bottom).  down(N) :- M is N - 1, down(M), n.`;
test('catch/3 takes an error only while its goal runs', () => agree(M, [
  'catch(throw(a), X, true)', 'catch((m(X), X > 1, throw(f(X, Y, Y))), E, true)', 'catch(m(X), _, true)', 'catch(fail, _, true)',
  // its goal has given an answer: with others left, the last one, and with a cut behind it
  'catch(m(X), E, true), late(X)', 'catch((catch(m(X), _, true), late(X)), E, true)', 'catch(X = 1, _, true), throw(b)', 'catch((catch(n, _, fail), throw(b)), E, true)',
  'catch(m(X), _, true), !', 'catch((catch(m(X), _, true), !, throw(X)), E, true)', 'catch((m(X), !, throw(X)), E, true)',
  // the run goes back into the goal
  'catch((m(X), ( X > 2 -> throw(x) ; true )), E, true)', 'catch(m(X), E, true), catch(late(X), E, true)', 'catch((m(X), catch((m(Y), Y > X, throw(Y)), 2, true)), E, true)',
  // the term does not fit, the third argument has an error, or many answers
  'catch(throw(a), b, true)', 'catch(catch(throw(a), b, true), E, true)', 'catch(catch(throw(a), a, throw(c)), E, true)', 'catch(throw(a), a, throw(a))', 'catch(throw(a), _, m(X))', 'm(X), catch(throw(a), _, (m(Y), !))',
  'catch(throw(f(X, Y)), f(Z, Z), true)', 'catch(throw(a), X, X = a)', 'catch(down(20), E, true)', 'catch(down(3), other, true) ; X = 1',
]));
test('an error takes all values back, and its term is a copy', () => agree(M, [
  'catch((X = 1, throw(e)), e, true)', 'X = f(Y), catch((Y = 1, throw(X)), E, true)', 'X = f(Y), catch(throw(X), f(1), true)', 'catch((X = Y, throw(g(X, Y, _))), g(A, B, C), same(A, 1))', 'm(X), catch((Y = X, throw(Y)), Z, true)',
]));
test('the arguments of catch/3, and calls of it', () => agree(M, [
  'catch(G, E, true)', 'catch(1, E, true)', 'catch(1, error(E, _), true)', 'catch((m(X), 1), error(E, _), true)', 'catch(throw(_), error(E, _), true)', 'catch(throw(a), _, G)', 'catch(throw(a), _, 1)', 'G = throw(a), catch(G, E, true)',
  'call(catch, throw(a), E, true)', 'G = catch(m(X), _, true), G, X > 1', 'catch(nosuch(1), error(E, _), true)', 'catch(call(nosuch, 1, 2), error(E, _), true)', 'once(catch(m(X), _, true))', '\\+ catch(throw(a), a, fail)',
]));

test('findall/3', () => agree(M, [
  'findall(X, m(X), L)', 'findall(X-Y, (m(X), m(Y), X < Y), L)', 'findall(X, fail, L)', 'findall(f(X, Y, X), m(_), L)', 'findall(X, m(X), [A, B|C])', 'findall(X, m(X), [A])', 'findall(X, m(X), [A, 2, A])', 'findall(X, (m(X), X > 1 ; X = 7), L)', 'findall(X, (m(X), !), L)',
  'findall(X-L, (m(X), findall(Y, (m(Y), Y < X), L)), R)', 'm(X), findall(Y, (m(Y), Y >= X), L)', 'findall(X, m(X), L), m(X)', 'G = m(X), findall(X, G, L)', 'call(findall(X), m(X), L)',
  // errors in its goal: what it has collected so far goes
  'findall(X, (m(X), late(X)), L)', 'catch(findall(X, (m(X), late(X)), L), E, true)', 'catch(findall(X, (m(X), late(X)), _), _, true), findall(Y, m(Y), L)', 'findall(Z, (m(X), catch((X > 1, throw(X)), Z, true)), L)',
  'findall(X, (m(X), catch(findall(Y, (m(Y), late(Y)), _), _, true)), L)', 'findall(X, G, L)', 'findall(X, 1, L)', 'findall(X, m(X), a)', 'findall(X, m(X), [1|a])', 'findall(X, throw(a), a)', 'catch(findall(X, m(X), [1|a]), error(E, _), true)',
]));

test('arithmetic without a value is an error of the standard', () => {
  agree(M, [
    'X is Y + 1', 'X is foo + 1', 'X is foo(1)', 'X is foo(1, 2) + Z', 'X is Z + foo(1, 2)', 'X is 1 // 0', 'X is 1 mod 0', 'X is 1 rem 0', 'X is (1 // 0) + Z', 'X is Z + (1 // 0)', 'X is - a', 'X is - Z', 'X is a', 'X is Y',
    // the value of a variable can be an expression
    'X = 1 + 2, Y is X * 2', 'X = 1 // 0, Y is X', 'X = Y, Z is X', 'X = f(1), Y is 1 - X', 'X = 2 * 3, X > 5', 'X = 2 + 3, 5 =:= X, Y = X',
    // an error in a test is no answer "no": the next clause is not tried
    'k(a)', 'k(_)', 'big(_, R)', 'big(a, R)', 'big(0, R)', 'big(1 + 1, R)', '1 < a', 'foo < 1', '1 =:= Z', '( a < 1 -> X = 1 ; X = 2 )', '\\+ 1 < a', 'm(X), Y is 6 // (X - 2)',
    'a is 1', 'f(X) is 1', '1 is 1 // 0', 'a is foo', 'X is 7 rem 2', 'X is -7 rem 2', 'X is 7 rem -2', 'X is -7 mod 2', 'X is 7 mod -2', 'X is -7 // 2',
    'catch(X is 1 // 0, error(E, _), true)', 'catch(m(X), _, true), Y is X // (X - 2)', 'G = (X is 1 // 0), G', 'G = (X is foo + 1), G', 'G = (X is Y), G', 'G = (Y < 1), catch(G, error(E, _), true)', 'call(is, X, 7 rem 2)',
  ]);
  // Integers have 28 bits here, and what is in between has 32.
  for (const [goal, want] of [
    ['X is 134217727 + 1', 'error evaluation_error(int_overflow)'], ['X is (134217727 + 134217727) - 134217727', 'X = 134217727'], ['X is 134217727 * 134217727', 'error evaluation_error(int_overflow)'], ['X is -134217728', 'X = -134217728'],
    ['Y = 134217727, X is Y + 1', 'error evaluation_error(int_overflow)'], ['Y = 134217727, X is Y + Y - Y', 'Y = 134217727, X = 134217727'], ['X is (-134217728 * 16) // -1', 'error evaluation_error(int_overflow)'], ['X is (-134217728 * 16) rem -1', 'X = 0'],
    ['quotient(-134217728, -1, X)', 'error evaluation_error(int_overflow)'], ['quotient(-134217728, 16, X)', 'X = -134217728'], ['rest(-134217728, -1, X)', 'X = 0'], ['rest(-7, 5, X)', 'X = -2'], ['by(-134217728, X)', 'error evaluation_error(int_overflow)'], ['X is - (-134217728 * 16)', 'error evaluation_error(int_overflow)'],
    ['X = 134217727 * 134217727, X > 0', 'error evaluation_error(int_overflow)'], ['1 < 134217727 * 134217727', 'error evaluation_error(int_overflow)'], ['1 < 134217727 + 1', 'yes'], ['G = (X is 134217727 + 1), G', 'error evaluation_error(int_overflow)'],
  ]) for (const engine of ['mid', 'wasm', 'native'] as const) assert.equal(ask('quotient(X, Y, Z) :- Z is (X * 16) // Y.  rest(X, Y, Z) :- Z is (X * 16) rem Y.  by(X, Z) :- Z is (X * 16) // -1.', goal, { engine }).got, want, `${goal} ${engine}`);
});

const LOOPS = `loop(0, _) :- !.  loop(N, G) :- step(G, N), M is N - 1, loop(M, G).
  step(catch, _) :- catch(n, _, true).  step(throw, N) :- catch(throw(f(N)), f(_), true).  step(findall, _) :- findall(X, m(X), [_, _]).
  step(left, _) :- catch(findall(X, (m(X), late(X)), _), late(_), true).  step(arithmetic, N) :- catch(_ is N // 0, error(_, _), true).
  n.  m(1).  m(2).  late(X) :- X > 1, throw(late(X)).
  twice(0, a) :- !.  twice(N, f(X, X)) :- M is N - 1, twice(M, X).
  build(0, []) :- !.  build(N, [N|T]) :- M is N - 1, build(M, T).
  left(0, a) :- !.  left(N, f(T, g(N))) :- M is N - 1, left(M, T).
  shared :- twice(40, T), findall(T, n, [U]), U = f(A, _), A = f(_, _).
  circle :- X = f(X, Y), findall(X, n, [Z]), var(Y), Z = f(Z1, 1), Z1 = f(_, W), W =:= 1.
  circle([A, B, C]) :- X = [a|X], catch(throw(X), [A, B, C|_], true).
  endless(E) :- L = [a|L], catch(findall(_, n, L), error(type_error(E, _), _), true).
  long :- build(300000, L), findall(L, n, [M]), M = [300000|_].  deep :- left(300000, L), findall(L, n, [M]), M = f(_, g(300000)).
  grow(L) :- grow([a|L]).  more :- more.  more.  down :- down, n.
  f(0, a) :- !.  f(N, X) :- M is N - 1, f(M, Y), X = g(Y, N, N, N, N, N).
  many(X) :- d(A), d(B), d(C), d(D), d(E), X = [A, B, C, D, E].  d(1).  d(2).  d(3).  d(4).  d(5).  d(6).  d(7).  d(8).
  trash(0) :- !.  trash(N) :- build(100, _), M is N - 1, trash(M).
  many(N, N) :- !.  many(_, _).  many(M, N) :- K is M + 1, many(K, N).`;
const KB = 1 << 10, MB = 1 << 20, tight: Options = { heapBytes: MB, envBytes: 128 * KB, choiceBytes: 128 * KB, sideBytes: 128 * KB };
test('a loop with an error or a findall/3 in each step needs constant memory', () => {
  for (const [step, n] of [['catch', 1000000], ['throw', 300000], ['findall', 300000], ['left', 200000], ['arithmetic', 300000]]) assert.equal(ask(LOOPS, `loop(${n}, ${step})`, { compile: { ...large, ...tight } }).got, 'yes', String(step));
});
test('terms outside of the heap: shared, deep, long, and such that contain themselves', () => {
  for (const [goal, want, options = {}] of [
    ['X = f(Y), findall(X, n, [Z]), X = f(1)', 'X = f(1), Y = 1, Z = f(_A)'],               // the marks of the copy are gone from X
    ['X = [Y|T], findall(X, n, [Z]), Y = 1, T = []', 'X = [1], Y = 1, T = [], Z = [_A|_B]'],
    ['findall(X-f(X, Y, Y), n, [Z])', 'Z = _A-f(_A,_B,_B)'],
    ['shared', 'yes'], ['circle', 'yes'], ['circle(E)', 'E = [a,a,a]'], ['endless(E)', 'E = list'],
    ['long', 'yes', { heapBytes: 16 * MB, sideBytes: 8 * MB, envBytes: MB }], ['deep', 'yes', { heapBytes: 32 * MB, sideBytes: 16 * MB, envBytes: MB }],
  ] as [string, string, Options?][]) for (const engine of ['wasm', 'native'] as const) assert.equal(ask(LOOPS, goal, { engine, compile: { ...large, ...options } }).got, want, `${goal} ${engine}`);
});
test('full memory is an error that a program can catch, and it goes on afterwards', () => {
  const error = 'error(resource_error(M), _)';
  for (const [what, goal, options] of [
    ['the heap', 'grow([])', {}], ['the heap, between two clauses that end', 'f(60000, X)', { envBytes: 8 * MB }], ['environments', 'down', {}], ['choice points', 'more', {}], ['the side area', 'findall(X, many(X), _)', { heapBytes: 4 * MB, sideBytes: 128 * KB }],
    ['the heap, for the answers of findall/3', '( build(100, L), findall(L, many(1, 4000), _) )', { sideBytes: 8 * MB }], ['the side area, for a term that is thrown', '( build(10000, L), throw(L) )', { sideBytes: 64 * KB, envBytes: MB }],
  ] as [string, string, Options][]) for (const engine of ['mid', 'wasm', 'native'] as const) {
    if (engine === 'mid' && what.startsWith('the heap')) continue;                          // the interpreter collects a full heap for seconds
    const how = { engine, compile: { ...large, ...options } }, twice = `catch(${goal}, ${error}, true), catch(${goal}, ${error}, true), findall(Y, m(Y), Ys), X = done, L = done`;
    assert.equal(ask(LOOPS, goal, how).got, 'error resource_error(memory)', `${what} ${engine}`);
    assert.match(ask(LOOPS, twice, how).got, /M = memory.* Ys = \[1,2\]/, `${what} ${engine}`);
  }
  // A collection makes room for the answers, and the program is not at its end.
  assert.equal(ask(LOOPS, 'trash(1000), findall(X, many(X), L), L = [_|_], R = 1, fail ; R = 2', { compile: { ...large, sideBytes: 8 * MB, heapBytes: 4 * MB, first: 1 << 20 } }).got, 'R = 2');
});

test('errors for full memory do not pile up in the side area, when no catch/3 has room to take one', () => {
  const P = `build(0, []) :- !.  build(N, [N|T]) :- M is N - 1, build(M, T).
    down(0, _) :- throw(f(1, 2, 3, 4, 5, 6, 7)).  down(K, L) :- K > 0, M is K - 1, catch(down(M, L), other, true), keep(L).  keep(_).`;
  let refused = 0;
  for (let n = 8184; n < 8192; n++) {                     // for two of these the list leaves room for one more call, and not for an error
    const { c, e } = run(P, `build(${n}, L), down(100, L)`, 'wasm', { heapBytes: 192 * KB });
    assert.equal(e.start(), 2);
    const m = e.memory(), used = m.getInt32(c.at.side, true) - c.at.sides - 8;
    assert.ok(used <= 40, `${n}: ${used} bytes`);
    if (m.getInt32(c.at.collections, true) > 200) refused++;
  }
  assert.ok(refused > 0);
});

// The run goes back into a catch/3 inside of a findall/3, and it throws there. The answers so far belong to the findall/3 and stay;
// those of a findall/3 inside of the catch/3 go.
test('an error keeps the answers of the findall/3 around its catch/3, and gives up those inside', () => {
  const P = `q(1). q(2). q(3).
    c(X) :- catch((X = 1 ; X = 2 ; throw(oops)), oops, X = 3).
    d(X) :- catch((q(X) ; throw(f(big, [term, 1, 2, 3]))), f(_, L), X = L).
    e(X) :- catch((q(X), (X < 3 -> true ; Y is X + a, X = Y)), error(E, _), X = E).
    given_up(X) :- catch((q(X) ; findall(Y, (q(Y) ; findall(Z, (c(Z) ; throw(Z)), _)), _)), _, X = 4).
    loop(0) :- !.  loop(N) :- catch(findall(X, (q(X) ; throw(a)), _), a, true), M is N - 1, loop(M).
    many(I, N) :- I =< N.  many(I, N) :- I < N, J is I + 1, many(J, N).`;
  for (const [goal, want] of [
    ['findall(X, c(X), L)', '[1,2,3]'], ['findall(X, d(X), L)', '[1,2,3,[term,1,2,3]]'], ['findall(X, e(X), L)', '[1,2,type_error(evaluable,a/0)]'],
    ['findall(X-Y, (c(X), c(Y)), L)', '[1-1,1-2,1-3,2-1,2-2,2-3,3-1,3-2,3-3]'], ['findall(M, (q(X), findall(X-Y, c(Y), M)), L)', '[[1-1,1-2,1-3],[2-1,2-2,2-3],[3-1,3-2,3-3]]'],
    ['findall(X, (catch((q(X) ; throw(a)), a, fail) ; X = 4), L)', '[1,2,3,4]'], ['catch(findall(X, (q(X) ; throw(a)), _), a, true), findall(X, q(X), L)', '[1,2,3]'],
    ['findall(X, (given_up(X) ; X = 5), L)', '[1,2,3,4,5]'], ['findall(X-Y, (given_up(X), q(Y), Y > 2), L)', '[1-3,2-3,3-3,4-3]'],
  ]) for (const engine of ['mid', 'wasm', 'native'] as const) for (const collect of [true, 'stress'] as const)
    assert.equal(ask(P, `${goal}, L = [_|_]`, { engine, compile: { ...large, collect } }).got.match(/(?:^|, )L = (.*?)(, [A-Z]\w* = .*)?$/)?.[1], want, `${goal} ${engine} ${collect}`);
  // Nothing is left in the side area: neither of 100,000 errors, nor of answers for which the heap has no room.
  for (const engine of ['wasm', 'native'] as const) for (const [goal, options] of [
    ['loop(100000)', { sideBytes: 64 * KB }], ['findall(X, (q(X), loop(1000)), [1, 2, 3])', { sideBytes: 64 * KB }],
    ['catch(findall(f(X, X, X, X), many(1, 8000), _), error(resource_error(_), _), true)', { heapBytes: 256 * KB, sideBytes: MB }],
  ] as [string, Options][]) {
    const { c, e } = run(P, goal, engine, options);
    try {
      assert.equal(e.start(), 1, `${goal} ${engine}`);
      assert.equal(e.memory().getInt32(c.at.side, true) - c.at.sides, 8, `${goal} ${engine}`);
    } finally { e.close(); }
  }
});

/** The states of a catch/3 and what a mistake in them would lose or keep: every collection is compared, and what is given up is overwritten */
const STATES: [string, string, string][] = [
  ['its goal has been left with answers open', 'catch((catch(m(X), _, true), X > 1, throw(late)), E, true)', '_, late'],
  ['two answers', 'catch(m(X), _, true)', '1 ; 2'],
  ['one catch/3 behind another', 'catch(throw(a), _, true), catch(m(5), _, true), X = 1', ''],
  ['the term of the error is all that is left', 'catch((X = f(Y), Y = 1, n, throw(X)), E, true), n, n', '_, _, f(1)'],
  ['answers wait outside of the heap while collections run', 'findall(X-Y, (m(X), n, m(Y), n), L), n', '_, _, [1-1,1-2,2-1,2-2]'],
  ['a term that has been copied', 'X = f(Y), findall(X, n, _), n, X = f(Z), Z = 1', 'f(1), 1, 1'],
  ['an error in a test in front of a cut', 'big(_, R)', 'error error(instantiation_error,_)'],
  ['an error in the last test', 'k(a)', 'error error(type_error(evaluable,a/0),_)'],
];
test('errors and collections together', () => {
  for (const heapTop of ['argument', 'global'] as const) for (const optimized of [false, true]) for (const [what, goal, want] of STATES) {
    const c = prolog.open(LOOPS + '\nk(X) :- X > 1, !.  k(_).  big(X, R) :- X > 0, !, R = big.  big(_, small).', { compile: { ...large, collect: 'stress', watch: true, heapTop } }).compile(goal);
    if (optimized) optimize(c);
    const shown = (ts: Term[]) => ts.map(t => writeq(t)).join(', ').replace(/_G\d+/g, '_');
    let got: string;
    try { got = answers(c, watched(c)).map(shown).join(' ; '); } catch (e) { if (!(e instanceof Uncaught)) throw e; got = 'error ' + shown([e.term]); }
    assert.equal(got, want, `${what} ${heapTop} ${optimized}`);
  }
});
