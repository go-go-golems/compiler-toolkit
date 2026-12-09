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
import { PROGRAMS, fixture } from './corpus.ts';
import { int32Argument, rng } from './rng.ts';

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

/** why the reference gave no answer for an input: it ran out of steps, of calls, or of stack */
class Budget extends Error {}

/**
 * Every integer function of every corpus program on the ign interpreter, as JavaScript calls it, with a bound on the
 * values one call evaluates (rt.fuel) and on the calls one input makes (so that recursion is bounded too): an input that
 * exceeds either, or the stack, gives null, and is skipped rather than hung on (sum(2147483647) loops 2³¹ times,
 * collatz(0) forever, fib(64) makes 2⁴⁴ calls).
 */
function bounded(program: string, fuel: number, maxCalls: number): Map<string, (args: number[]) => unknown | null> {
  const { module } = translate(importProgram(fixture(program).listing));
  const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: { log() {} } } }));
  const closures = new Map<string, (...a: number[]) => unknown>();
  const make = rt.newClosure.bind(rt);
  rt.newClosure = (fn, context) => {
    const c = make(fn, context) as (...a: number[]) => unknown;
    closures.set(fn, c);
    return c;
  };
  rt.main();
  rt.fuel = fuel;
  let calls = 0;
  const call = rt.call.bind(rt);
  rt.call = (callee, receiver, args) => {
    if (++calls > maxCalls) throw new Budget();
    return call(callee, receiver, args);
  };
  return new Map(
    [...closures].map(([name, c]) => [
      name,
      (args: number[]) => {
        calls = 0;
        try {
          return c(...args);
        } catch (e) {
          if (e instanceof Budget || e instanceof RangeError || /out of fuel/.test(String(e))) return null;
          throw e;
        }
      },
    ]),
  );
}

test('random arguments: every integer function of the corpus, through tjs before and after check elimination and mid', () => {
  const r = rng(0x7a5);
  const PER_FUNCTION = 300;
  let functions = 0;
  let ran = 0;
  let skipped = 0;
  for (const program of PROGRAMS) {
    const { tjs } = speculate(translate(importProgram(fixture(program).listing)).module);
    if (!tjs.fns.length) continue;
    const before = tjs.clone();
    tjs.apply(checkElimination);
    const low = lowerTjs(tjs);
    const ctx: { call(f: number, a: unknown[]): unknown[] } = { call: (f, a) => low.ir.run(low.names[f], a, ctx) as unknown[] };
    // the bounds: 20,000 values a call (about 2,000 iterations of sum's loop), 20,000 calls an input
    const ref = bounded(program, 20_000, 20_000);
    for (const f of tjs.fns) {
      const name = f.name;
      const reference = ref.get(name);
      assert.ok(reference, `${program}: ${name} has no closure after the program ran`);
      functions++;
      for (let k = 0; k < PER_FUNCTION; k++) {
        const args = f.params.map(() => int32Argument(r));
        const want = reference(args);
        if (want === null) {
          skipped++;
          continue;
        }
        ran++;
        const exact = typeof want === 'number' && (want | 0) === want && !Object.is(want, -0);
        const outcome: Record<string, Outcome> = { before: runTjs(before, name, args), after: runTjs(tjs, name, args) };
        for (const stage of ['before', 'after'] as const) {
          const got = outcome[stage];
          if (got !== 'deopt') assert.equal(got, want, `${name}(${args}) ${stage} check elimination`);
          if (!exact) assert.equal(got, 'deopt', `${name}(${args}) is ${String(want)} in JavaScript: tjs ${stage} check elimination must deopt`);
        }
        if (outcome.before !== 'deopt') assert.notEqual(outcome.after, 'deopt', `${name}(${args}): check elimination added a deopt`);
        const m = run(() => (low.ir.run(name, args, ctx) as number[])[0]);
        assert.equal(m, outcome.after === 'deopt' ? 'trap' : outcome.after, `${name}(${args}) on mid`);
      }
    }
  }
  // every integer function of the corpus (a change of the corpus or of speculation changes this count), and most inputs
  // answered: the skipped ones are loops and recursions the bounds cut short (collatz from 0 or below, sum and countdown
  // of large counts, fib of large arguments)
  if (process.env.CTK_JS_RANDOM_STATS) console.log(`random arguments: ${functions} functions, ${ran} inputs ran, ${skipped} skipped`);
  assert.equal(functions, 34);
  assert.ok(ran > skipped * 4, `${ran} inputs ran, ${skipped} skipped`);
});
