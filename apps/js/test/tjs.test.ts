// Step 3: tjs. Its oracle is step 2: a tjs function, run on the toolkit's interpreter with its evals, returns what the
// ign interpreter returns for the same arguments, or stops with Deopt, and it must stop where JavaScript's result is not
// an int32. Check elimination must keep that true while removing checks; and the mid lowered from tjs traps exactly
// where tjs deopts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { ARITH, Deopt, HostRuntime, checkElimination, checksOf, eliminateChecks, importProgram, lowerTjs, speculate, translate } from '../src/index.ts';
import type { TjsIR } from '../src/index.ts';
import { fixture } from './corpus.ts';

/** [program, function, argument lists]; some lists leave int32 on purpose */
export const CASES: [string, string, number[][]][] = [
  ['sum.js', 'sum', [[0], [1], [10], [1000], [-5], [65536], [65537], [100000]]],
  ['fib.js', 'fib', [[0], [1], [2], [15], [20], [-2147483648]]],
  ['gcd.js', 'gcd', [[48, 18], [17, 5], [0, 0], [5, 0], [-48, 18], [2147483647, 2], [-2147483648, -1]]],
  ['gcd.js', 'collatz', [[1], [2], [27], [97], [113383]]],
  ['bits.js', 'popcount', [[0], [255], [-1], [-2147483648]]],
  ['nested.js', 'outer', [[-2147483647], [-1073741824], [0], [1], [-5]]],
];

type Outcome = number | 'deopt' | 'trap';
const run = (f: () => unknown): Outcome => {
  try {
    return f() as number;
  } catch (e) {
    if (e instanceof Deopt) return 'deopt';
    return 'trap';
  }
};

/** the function's closure on the ign interpreter, made by running the program's top level with a silent console */
function reference(program: string, name: string): (...a: number[]) => unknown {
  const { module } = translate(importProgram(fixture(program).listing));
  const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: { log() {} } } }));
  const closures = new Map<string, unknown>();
  const make = rt.newClosure.bind(rt);
  rt.newClosure = (fn, context) => {
    const c = make(fn, context);
    closures.set(fn, c);
    return c;
  };
  rt.main();
  return closures.get(name) as (...a: number[]) => number;
}

const runTjs = (tjs: ModuleOf<TjsIR>, name: string, args: number[]): Outcome => {
  const ctx = { call: (t: string, a: unknown[]): unknown => tjs.run(t, a, ctx) };
  return run(() => tjs.run(name, args, ctx));
};

const checks = (tjs: ModuleOf<TjsIR>, name: string): number => tjs.fn(name).values().reduce((n, v) => n + (v.kind in ARITH ? checksOf(v).length : 0), 0);

test('tjs, before and after check elimination: the interpreter\'s number, or a deopt where JavaScript leaves int32', () => {
  for (const [program, name, argLists] of CASES) {
    const ref = reference(program, name);
    const { tjs } = speculate(translate(importProgram(fixture(program).listing)).module);
    tjs.apply(tk.std.verifySSA);
    const before = tjs.clone();
    tjs.apply(checkElimination);
    tjs.apply(tk.std.verifySSA);
    for (const args of argLists) {
      const want = ref(...args);
      const exact = typeof want === 'number' && (want | 0) === want && !Object.is(want, -0);
      for (const [stage, m] of [['before', before], ['after', tjs]] as const) {
        const got = runTjs(m, name, args);
        if (got !== 'deopt') assert.equal(got, want, `${name}(${args}) ${stage} check elimination`);
        if (!exact) assert.equal(got, 'deopt', `${name}(${args}) is ${String(want)} in JavaScript: tjs ${stage} check elimination must deopt`);
      }
      // removing a check never adds a deopt
      if (runTjs(before, name, args) !== 'deopt') assert.notEqual(runTjs(tjs, name, args), 'deopt', `${name}(${args})`);
    }
  }
});

test('mid lowered from tjs traps exactly where tjs deopts, and returns the same numbers', () => {
  for (const [program, name, argLists] of CASES) {
    const { tjs } = speculate(translate(importProgram(fixture(program).listing)).module);
    tjs.apply(checkElimination);
    const low = lowerTjs(tjs);
    low.ir.apply(tk.std.verifySSA);
    low.ir.apply(verifyMid);
    const ctx: { call(f: number, a: unknown[]): unknown[] } = { call: (f, a) => low.ir.run(low.names[f], a, ctx) as unknown[] };
    for (const args of argLists) {
      const t = runTjs(tjs, name, args);
      const m = run(() => (low.ir.run(name, args, ctx) as number[])[0]);
      assert.equal(m, t === 'deopt' ? 'trap' : t, `${name}(${args})`);
    }
  }
});

test('check elimination removes what dominating branches and constants decide', () => {
  const cases: [string, string, number, number][] = [
    // i < n guards i + 1; s + i keeps its check
    ['sum.js', 'sum', 2, 1],
    // !(n < 2) guards n - 1 and n - 2; fib(n - 1) + fib(n - 2) keeps its check
    ['fib.js', 'fib', 3, 1],
    // b !== 0 guards a % b's divisor; its -0 check stays
    ['gcd.js', 'gcd', 2, 1],
    // n % 2 === 0 makes n / 2 exact; constants decide the rest of / and %; 3 * n cannot be -0
    ['gcd.js', 'collatz', 10, 4],
  ];
  for (const [program, name, before, after] of cases) {
    const { tjs } = speculate(translate(importProgram(fixture(program).listing)).module);
    assert.equal(checks(tjs, name), before, `${name} before`);
    const stats = eliminateChecks(tjs.fn(name));
    assert.equal(stats.before, before);
    assert.equal(checks(tjs, name), after, `${name} after`);
  }
  // collatz's n / 2 has no check left: it is the plain op
  const { tjs } = speculate(translate(importProgram(fixture('gcd.js').listing)).module);
  tjs.apply(checkElimination);
  assert.equal(tjs.fn('collatz').values().filter(v => (v.kind as string) === 'int32_div').length, 1);
});

test('a mid value traces back through tjs and ign to the bytecode instruction', () => {
  const { tjs } = speculate(translate(importProgram(fixture('sum.js').listing)).module);
  tjs.apply(checkElimination);
  const add = lowerTjs(tjs).ir.fn('sum').values('i32.add')[0];
  const lines = String(add.trace()).split('\n');
  assert.match(lines[0], /^mid +%\d+ = i32\.add/);
  assert.match(lines[1], /^tjs +%\d+ = checked_int32_add/);
  assert.match(lines[2], /^ign +%\d+ = add/);
  assert.match(lines.at(-1)!, /^source +Add r0, \[1\] +sum@13$/);
});
