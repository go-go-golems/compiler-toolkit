import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, compile, engines, optimize, readGoal, readProgram, Uncaught } from '../src/index.ts';
import { cmp, con, variable } from '../src/cells.ts';
import { conjuncts } from '../src/reader.ts';
import type { Options } from '../src/index.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { CHECKS, large, small } from './conform.ts';
import { numbers } from './random.ts';
import { load, text } from './reference.ts';
import { together } from './together.ts';

/** the options of the compiler, the engine, and whether the program is optimized, in the first and in the second run of `npm test` */
const FIRST: [Options, string, boolean][] = [[{}, 'native', true], [{ heapTop: 'global' }, 'wasm', true], [{ index: false }, 'mid', false], [{ shallow: false }, 'wasm', false]];
const SECOND: [Options, string, boolean][] = [[{}, 'wasm', true], [{ heapTop: 'global' }, 'native', false], [{ index: false, shallow: false }, 'wasm', false]];

for (const [name, { p, q }] of Object.entries(PROGRAMS)) test(`${name}: all answers in order, on every engine`, () => {
  const { clauses, goals, vars, machine } = load(p, q), want: string[] = [];
  while (machine.next()) want.push(text(machine.values(vars)));
  for (const [options, engine, optimized] of CHECKS ? SECOND : FIRST) {
    if (engine === 'mid' && ['tak', 'queens', 'zebra'].includes(name)) continue;      // minutes on the interpreter
    const c = compile(clauses, goals, { ...small, ...options });
    if (optimized) optimize(c);
    const e = engines[engine](c.program, c.at.end);
    try { assert.deepEqual(answers(c, e).map(text), want, `${engine} ${JSON.stringify(options)} ${optimized ? 'optimized' : ''}`); } finally { e.close(); }
  }
});

const run = (p: string, q: string, options: Options = {}) => {
  const { clauses, goals } = load(p, q), c = compile(clauses, goals, { ...large, ...options });
  return { c, wasm: engines.wasm(c.program, c.at.end) };
};

test('a loop of a million calls needs no stack', () => {
  const { wasm } = run('count(0).\ncount(N) :- N > 0, M is N - 1, count(M).', 'count(1000000)');
  assert.equal(wasm.start(), 1);
});

test('nothing is searched behind the last answer that was asked for', () => {
  const { c, wasm } = run('p(1).\np(2).\np(X) :- loop(X).\nloop(X) :- loop(X).', 'p(X)');
  for (const n of [0, 1, 2]) assert.deepEqual(answers(c, wasm, n).map(text), ['1', '2'].slice(0, n));
});

/** for assert.throws: the error for full memory */
const full = (x: unknown) => x instanceof Uncaught && text([x.term]) === 'error(resource_error(memory),_0)';
test('an area that is full is an error of the program, and the engine can begin again', () => {
  const program = `len(0, 0).\nlen(N, L) :- N > 0, M is N - 1, len(M, K), L is K + 1.\ngrow(L) :- grow([a|L]).\np(N) :- q(N), p(N).\nq(_).\nq(_).
    try(1, L) :- len(100, L).\ntry(2, _) :- len(100000, _).\ntry(3, _) :- grow([]).\ntry(4, _) :- p(1).`;
  assert.equal(run(program, 'len(100000, L)', { envBytes: 1 << 23, heapBytes: 1 << 23 }).wasm.start(), 1);
  const areas = ['the environments', 'the heap', 'the choice points'], { clauses } = readProgram(program);
  const many = together(clauses, areas.map((_, i) => readProgram(`t :- ( X = 1 ; X = ${2 + i} ), try(X, L).`).clauses[0].body), large, false), c = many.compiled, e = engines[CHECKS ? 'wasm' : 'native'](c.program, c.at.end);
  try {
    for (const [k, what] of areas.entries()) {
      for (let twice = 0; twice < 2; twice++) assert.throws(() => answers(c, many.ask(e, k)), (x: unknown) => full(x) && (x as Uncaught).found.map(a => text(many.values(a))).join() === '1, 100', what);
      assert.equal(e.redo(), 0);
    }
  } finally { e.close(); }
});

test('clauses that end one after the other do not write over the end of the heap', () => {
  /** N clauses that each build a term behind their last call, so that no predicate is entered while the heap grows */
  const returns = (numbers: number, lengths: number[], options: Options) => {
    const ns = Array(numbers).fill('N').join(', ');
    const { compiled: c, ask } = together(readProgram(`f(0, a) :- !.\nf(N, X) :- M is N - 1, f(M, Y), X = g(Y, ${ns}).\nok(a, _) :- !.\nok(g(Y, ${ns}), N) :- M is N - 1, ok(Y, M).\nt(N) :- f(N, X), ok(X, N).`).clauses, lengths.map(n => [cmp('t', con(n))]), { ...large, ...options }, false);
    const e = engines.wasm(c.program, c.at.end);
    return lengths.map((_, k) => ask(e, k).start());
  };
  const heap: Options = { envBytes: 1 << 21, choiceBytes: 1 << 20 };                    // of 1 MB
  assert.deepEqual(returns(5, [20_000, 31_000, 35_000, 40_000, 60_000], heap), [1, 2, 2, 2, 2]);
  // With the default sizes: 800,000 terms of 88 bytes are 6 MB more than the heap has, and the first environments lie behind it.
  const standard: Options = { heapBytes: undefined, envBytes: undefined, choiceBytes: undefined };
  assert.deepEqual(returns(20, [500_000, 800_000], standard), [1, 2]);
});

test('a long list in a head is matched, bound and compared', () => {
  const numbers = Array.from({ length: 1000 }, (_, i) => i), list = (xs: (number | string)[], end = '') => `[${xs}${end}]`;
  const program = `data(${list(numbers)}).\nlast([X], X).\nlast([_|T], X) :- last(T, X).`;
  const rows = [
    ['data(L), last(L, X)', '999'], ['data([0, X|_])', '1'], [`data(${list([...numbers.slice(0, 999), 'X'])})`, '999'],
    [`data(${list(numbers.slice(0, 999), '|X')})`, '[999]'], [`data(${list([...numbers, 'X'])})`, ''],
  ];
  const { clauses } = readProgram(program), { compiled: c, ask, values } = together(clauses, rows.map(([query]) => conjuncts(readGoal(query))), large, false), wasm = engines.wasm(c.program, c.at.end);
  assert.deepEqual(rows.map(([query], k) => [query, answers(c, ask(wasm, k), 1).map(a => text(values(a).slice(-1))).join()]), rows);
  assert.ok(c.program.ir.fns.reduce((n, f) => n + f.size, 0) < 60_000);           // with four such lists
});

test('arithmetic gives the exact number, or the error of the first part that has none', () => {
  const next = numbers(5), int = (n: number) => Math.floor(next() * n);
  const atoms = [0, 1, 2, 7, -1, -7, 1000, 46341, 2 ** 26, 2 ** 27 - 1, -(2 ** 27)];
  type Value = bigint | 'zero_divisor' | 'int_overflow';
  /** an expression over X and Y, and its value if every step of it fits in 32 bits */
  const expression = (d: number, x: number, y: number): [string, Value] => {
    if (d === 0 || int(4) === 0) { const k = int(3), v = k === 0 ? x : k === 1 ? y : atoms[int(atoms.length)]; return [k === 0 ? 'X' : k === 1 ? 'Y' : `(${v})`, BigInt(v)]; }
    const op = ['+', '-', '*', '//', 'mod', 'rem'][int(6)], [l, a] = expression(d - 1, x, y), [r, b] = expression(d - 1, x, y);
    const v: Value = typeof a === 'string' ? a : typeof b === 'string' ? b : op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : b === 0n ? 'zero_divisor' : op === '//' ? a / b : op === 'rem' ? a % b : ((a % b) + b) % b;
    return [`(${l} ${op} ${r})`, typeof v === 'string' || v === BigInt.asIntN(32, v) ? v : 'int_overflow'];
  };
  const seen = { exact: 0, zero_divisor: 0, int_overflow: 0 };
  const all = Array.from({ length: 300 }, () => { const x = atoms[int(atoms.length)], y = atoms[int(atoms.length)]; return [x, y, ...expression(3, x, y)] as const; });
  const cases = all.filter((_, i) => i % 2 === +CHECKS);                                // each run of `npm test` has its half
  const { compiled: c, ask, values } = together(readProgram(cases.map(([, , e], i) => `v${i}(X, Y, Z) :- Z is ${e}.`).join('\n')).clauses, cases.map(([x, y], i) => [cmp(`v${i}`, con(x), con(y), variable('Z'))]), { ...small, collect: false }, CHECKS ? false : undefined);
  const engine = engines[CHECKS ? 'mid' : 'wasm'](c.program, c.at.end);
  for (const [k, [x, y, e, v]] of cases.entries()) {
    const want = typeof v === 'string' || v >= -(2n ** 27n) && v < 2n ** 27n ? v : 'int_overflow';
    seen[typeof want === 'string' ? want : 'exact']++;
    let got: string;
    try { got = text(values(answers(c, ask(engine, k))[0])); } catch (e) { got = e instanceof Uncaught ? text([e.term]) : String(e); }
    assert.equal(got, typeof want === 'string' ? `error(evaluation_error(${want}),_0)` : String(want), `${x} ${y} ${e}`);
  }
  assert.ok(seen.exact > 30 && seen.zero_divisor > 10 && seen.int_overflow > 10, JSON.stringify(seen));
});

test('what the experiment does not do is refused when the program is compiled', () => {
  const p = 'q(1).\nq(2).\n';
  for (const [program, query, message] of [
    ["'$query'(1).", 'X = 1', /belong to the compiler/],
    [p, 'q(X), X = 1.5', /only 28-bit integers/],
    [p, 'X is 134217728', /only 28-bit integers/],
    [p, `q(X), Y = [${Array(9000).fill('a')}]`, /more than the heap test keeps free/],
  ] as [string, string, RegExp][]) assert.throws(() => run(program, query), message);
});
