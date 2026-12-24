// Garbage collection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, compile, engines, prolog, readGoal, readProgram, writeq } from '../src/index.ts';
import type { Compiled, Options } from '../src/index.ts';
import { cmp, con } from '../src/cells.ts';
import { conjuncts } from '../src/reader.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { watched } from './collector.ts';
import type { Seen } from './collector.ts';
import { CHECKS, small } from './conform.ts';
import { compare, compareGoals } from './random.ts';
import { load, text } from './reference.ts';
import { renamed, together } from './together.ts';

const open = (program: string, goal: string, options: Options = {}): Compiled => prolog.open(program, { compile: { ...small, ...options } }).compile(goal);
/** the example of the design: the first clause of pick/3 leaves garbage, a choice point, and variables that got a value behind it */
const EXAMPLE = `go(Z) :- swap(p(1, 2), X), swap(X, Y), pick(Y, _, Z).
  swap(p(A, B), p(B, A)).
  pick(Y, K, Z) :- K = tried(Y), Z = r(V), step, end(Y, V).
  pick(_, K, Z) :- K = none, Z = K.
  step.  end(Y, Y).`;

test('the words that the code behind a table slot reads', () => {
  const c = open(EXAMPLE, 'go(Z)'), m = engines.wasm(c.program, c.at.end).memory(), word = (a: number) => m.getInt32(a, true), at = (slot: number) => word(c.at.info + 4 * slot);
  const record = (a: number) => { const out: number[] = []; for (let q = a; q && (q === a || word(q)); q += 4) out.push(word(q)); return out; };
  assert.deepEqual(Object.fromEntries(c.names.slots.map((name, slot) => [name, record(at(slot))] as const).filter(([, words]) => words.length)), {
    'go/1 1.1': [0, 4, 8],                                // Z and X
    'go/1 1.2': [0, 4, 12],                               // Z and Y. Nobody reads X at E - 8 any more
    'pick/3 1.1': [0, 4, 8],
    'pick/3 or 2 #0': [12, 8, 12],                        // three arguments, and of these K and Z
    $answer: [0],
  });
  const [first, , third] = c.names.slots.map((_, slot) => at(slot));
  assert.equal(first, third);
});

/** the answers of a program whose collections are all compared with the host's collector */
const compared = (c: Compiled, most = 100) => { const seen: Seen = { collections: 0, cells: 0, kept: 0 }; return { found: answers(c, watched(c, seen), most).map(text), seen }; };

test('a collection leaves what the host\'s collector leaves, in the programs of the benchmark', () => {
  for (const [i, [name, { p, q }]] of Object.entries(PROGRAMS).entries()) {
    const heapTop = i % 2 === +CHECKS ? 'argument' : 'global', { clauses, goals, machine, vars } = load(p, q), want: string[] = [];
    while (machine.next()) want.push(text(machine.values(vars)));
    // A collection at every call would be 60,000 of them for tak.
    const rare: Record<string, number> = { tak: 1000, queens: 5, zebra: 50 }, how: Options = rare[name] ? { first: rare[name] } : { collect: 'stress' };
    const { found, seen } = compared(compile(clauses, goals, { heapBytes: 1 << 23, envBytes: 1 << 18, choiceBytes: 1 << 18, heapTop, watch: true, ...how }));
    assert.deepEqual(found, want, name);
    assert.ok(seen.collections > 1, `${name}: ${seen.collections}`);
  }
});

/** What a mistake in the collector would lose or keep: each program is short, and only this place leads to the cell. What, program, goal, answers */
const ROOTS: [string, string, string, string][] = [
  ['the variables of the query', 'n.', 'X = f(a), n, n', 'f(a)'],
  ['the arguments of the call', 'p(X) :- q(f(X)). q(T) :- r(T). r(f(a)).', 'p(X)', 'a'],
  ['the environments of the call', 'p(Y) :- X = f(b), n, X = f(Y). n.', 'p(Y)', 'b'],
  ['the arguments in a choice point', 'p(_) :- n, fail. p(f(X)) :- m(X). m(c). n.', 'p(f(X))', 'c'],
  ['the environments of a choice point', 'p(Y) :- X = f(d), c, X = f(Y). c :- n, fail. c. n.', 'p(Y)', 'd'],
  ['arguments that have no register', 'p(_, _, _, _, _, _, _, f(H), f(I), H-I).', 'p(1, 2, 3, 4, 5, 6, 7, f(h), f(i), X)', 'h-i'],
  ['a variable that two chunks read', 'p(Y) :- X = f(e), n, X = f(Z), n, X = f(Y), Z = Y. n.', 'p(Y)', 'e'],
  ['an argument that the second clause reads', 'p(_, _) :- n, fail. p(X, Y) :- X = f(Y). n.', 'p(f(g), Y)', 'g'],
  ['an argument that the third clause reads', 'p(_, _) :- n, fail. p(_, _) :- n, fail. p(X, Y) :- X = f(Y). n.', 'p(f(g), Y)', 'g'],
  ['a word without a value yet, with an old address in it', 't(Y) :- d, p(Y). d :- X = f(1, 2), Z = f(X, X), n, m(X, Z). m(_, _). p(Y) :- n, X = f(h), Z = X, n, X = f(Y), Z = X. n.', 't(Y)', 'h'],
  ['a value from behind a choice point', 'p(Y) :- X = f(Z), c, Z = k, n, X = f(Y). c. c. n.', 'p(Y)', 'k ; k'],
  ['a value that is taken back', 'p(X) :- X = 1, n, fail. p(2). n.', 'p(X)', '2'],
  ['a value that only the choice point could see, and that is taken back', 't(Y) :- p(_X, Y). p(X, _) :- X = 1, n, n, fail. p(X, Y) :- X = 2, Y = X. n.', 't(Y)', '2'],
  ['the example of the design', EXAMPLE, 'go(Z)', 'r(p(1,2)) ; none'],
  ['an entry of the trail whose choice point is cut', 't(V) :- a, s(W), q(W), n, V = W. s(_). q(V) :- b, V = 1, !. a. a. b. b. n.', 't(V)', '1 ; 1'],
  ['an entry in front of a choice point', 't(Y) :- a, s(W), q(W), c(Y), n(g(1, 2, 3, 4, 5, 6)). s(_). q(V) :- b, V = 1, !. a. a. b. b. c(1). c(2). n(_).', 't(Y)', '1 ; 2 ; 1 ; 2'],
];
test('each place that can hold a cell, with a collection at every call and what is given up overwritten', () => {
  const programs = ROOTS.map(([, program, goal], i) => renamed(readProgram(program).clauses, conjuncts(readGoal(goal)), `_${i}`));
  for (const [heapTop, plan] of [['argument', CHECKS ? undefined : false], ['global', CHECKS ? false : undefined]] as const) {
    const { compiled: c, ask, values } = together(programs.flatMap(p => p.clauses), programs.map(p => p.goals), { ...small, collect: 'stress', watch: true, heapTop }, plan), e = watched(c);
    assert.deepEqual(ROOTS.map(([what], k) => [what, answers(c, ask(e, k)).map(a => values(a).map(t => writeq(t)).join(', ')).join(' ; ')]), ROOTS.map(([what, , , want]) => [what, want]), `${heapTop} ${plan}`);
  }
  const { found } = compared(open(ROOTS.at(-1)![1], 't(Y)', { first: 5, watch: true }));          // and with cells that nobody needs between two collections
  assert.equal(found.join(' ; '), '1 ; 2 ; 1 ; 2');
});

test('random programs, with every collection compared', () => {
  for (const [compareAll, count, how, least] of (CHECKS ? [[compare, 10, { collect: 'stress' }, 100]] : [[compareGoals, 10, { collect: 'stress' }, 100], [compareGoals, 10, { collect: true, first: 8 }, 10]]) as [typeof compare, number, Options, number][]) {
    const { compared, skipped, seen } = compareAll('wasm', 12, count, { watch: true, ...how });
    assert.ok(compared >= .9 * count && seen.collections > least, JSON.stringify({ how, compared, skipped, seen }));
  }
});

const BUILD = `build(0, []) :- !.  build(N, [N|T]) :- M is N - 1, build(M, T).
  pairs(0, []) :- !.  pairs(N, [N-_|T]) :- M is N - 1, pairs(M, T).
  left(0, a) :- !.  left(N, f(T, g(N))) :- M is N - 1, left(M, T).
  right(0, a) :- !.  right(N, f(g(N), T)) :- M is N - 1, right(M, T).
  goal(0, true) :- !.  goal(N, (true , G)) :- M is N - 1, goal(M, G).
  trash(0) :- !.  trash(N) :- build(100, _), M is N - 1, trash(M).
  n(1).  n(2).  see(_, _).  steps(0) :- !.  steps(N) :- n(Y), !, see(_, Y), M is N - 1, steps(M).
  grow(L) :- grow([a|L]).`;
const MB = 1 << 20, areas: Options = { heapBytes: undefined, envBytes: undefined, choiceBytes: undefined, collect: true }, standard: Options = {}, little: Options = { heapBytes: MB, sideBytes: MB, first: 1 << 18 };
/** what, goal, sizes, and the least number of collections */
const LARGE: [string, string, Options, number][] = [
  ['a list of a million elements', 'build(1000000, L), trash(20000), L = [1000000|_]', standard, 5],
  ['a million pairs with variables', 'pairs(1000000, L), trash(20000), L = [1000000-_|_]', standard, 5],
  ['a term nested a million deep in its first argument', 'left(1000000, T), trash(20000), T = f(_, g(1000000))', standard, 5],
  ['a term nested a million deep in its last argument', 'right(1000000, T), trash(20000), T = f(g(1000000), _)', standard, 5],
  ['a list of 100,000 elements in a heap of 1 MB', 'build(100000, L), trash(1000), L = [100000|_]', { heapBytes: MB }, 5],
  ['a goal with a million parts', 'goal(1000000, G), G', standard, 5],
  ['a thrown term for which the heap has no room before a collection', 'build(50000, L), trash(500), catch(throw(L), M, true), M = [50000|_]', little, 1],
  ['a goal for which the heap has no room before a collection', 'goal(20000, G), trash(700), G', little, 1],
];
test('long and deep terms, and goals that need much room, on machine code too', () => {
  for (const options of new Set(LARGE.map(([, , options]) => options))) {
    const rows = LARGE.filter(row => row[2] === options), clauses = readProgram([BUILD, ...rows.map(([, goal], k) => `t(${k}) :- ${goal}.`)].join('\n')).clauses;
    const { compiled: c, ask } = together(clauses, rows.map((_, k) => [cmp('t', con(k))]), { ...small, ...areas, ...options }, false), e = engines[CHECKS ? 'wasm' : 'native'](c.program, c.at.end);
    try {
      for (const [k, [what, , , least]] of rows.entries()) {
        assert.equal(ask(e, k).start(), 1, what);
        const collections = e.memory().getInt32(c.at.collections, true);
        assert.ok(collections >= least, `${what}: ${collections} collections`);
      }
    } finally { e.close(); }
  }
});
test('a long loop needs little memory, and its cuts leave a short trail', () => {
  const c = open(BUILD, 'steps(1000000)', { collect: true }), e = engines.wasm(c.program, c.at.end), m = e.memory();
  assert.equal(e.start(), 1);
  assert.ok(m.getInt32(c.at.collections, true) > 100);
  assert.notEqual(m.getInt32(c.at.trail, true), 0);
  assert.equal(m.getInt32(c.at.trail + 4 * 16384, true), 0, 'no more entries than a collection has cells in front of it');
});
test('a heap whose cells are all needed is full after a few collections', () => {
  const c = open(BUILD, 'grow([])', { collect: true }), e = engines.wasm(c.program, c.at.end);
  assert.equal(e.start(), 2);
  assert.ok(e.memory().getInt32(c.at.collections, true) < 8);
});
