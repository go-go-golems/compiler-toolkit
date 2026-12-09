// Step 3: the first compiled code. Its oracle is step 2: an integer function lowered to mid returns what the ign
// interpreter returns for the same arguments, on mid's interpreter and as WebAssembly on node's own engine; and where
// JavaScript's result is not an int32, the compiled code traps instead of returning a wrong number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { optimizeMid, verifyMid } from '@go-go-golems/ctk-mid';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { compileMid } from '@go-go-golems/ctk-backend';
import { spawnSync } from 'node:child_process';
import { HostRuntime, importProgram, lowerIntegers, nativeModule, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';

const V8 = (globalThis as unknown as { WebAssembly: { instantiate(bytes: Uint8Array): Promise<{ instance: { exports: Record<string, (...a: number[]) => number> } }> } }).WebAssembly;

/** [program, function, argument lists]; some of the lists leave int32 on purpose */
const CASES: [string, string, number[][]][] = [
  ['sum.js', 'sum', [[0], [1], [10], [1000], [-5], [65536], [100000]]],
  ['fib.js', 'fib', [[0], [1], [2], [15], [20]]],
  ['gcd.js', 'gcd', [[48, 18], [17, 5], [0, 0], [5, 0], [-48, 18], [2147483647, 2], [-2147483648, -1]]],
  ['gcd.js', 'collatz', [[1], [27], [97], [113383]]],
  ['bits.js', 'popcount', [[0], [255], [-1], [-2147483648]]],
  // a bailout three calls deep: the trap unwinds every compiled frame
  ['nested.js', 'outer', [[-2147483647], [-1073741824], [0], [1], [-5]]],
  // the overflow checks in every operand form (x86-64: the operation and jo), at the edges of int32
  ['overflow.js', 'add', [[1, 2], [2147483647, 0], [2147483647, 1], [-2147483648, -1], [-2147483648, 2147483647], [1073741824, 1073741824]]],
  ['overflow.js', 'sub', [[1, 2], [-2147483648, 1], [2147483647, -1], [-1, 2147483647], [0, -2147483648], [-2147483648, -2147483648]]],
  ['overflow.js', 'mul', [[3, 4], [46340, 46340], [46341, 46341], [-2147483648, -1], [-2147483648, 1], [65536, 32768], [65536, -32768], [0, -5], [-1, 0]]],
  ['overflow.js', 'inc', [[0], [2147483646], [2147483647], [-2147483648]]],
  ['overflow.js', 'dec', [[0], [-2147483647], [-2147483648], [2147483647]]],
  ['overflow.js', 'rsub', [[0], [1], [-2147483646], [-2147483647], [-2147483648], [2147483647]]],
  ['overflow.js', 'triple', [[0], [715827882], [715827883], [-715827882], [-715827883]]],
  ['overflow.js', 'square', [[0], [46340], [46341], [-46341], [-1]]],
];

for (const optimize of [false, true])
  test(`integer functions: mid${optimize ? " after mid's optimizer" : ''} and Wasm compute what the interpreter computes, or trap`, async () => {
    for (const [program, name, argLists] of CASES) {
      const { module } = translate(importProgram(fixture(program).listing));
      const low = lowerIntegers(module);
      assert.ok(low.names.includes(name), `${name}: ${low.rejected.get(name)}`);
      if (optimize) optimizeMid(low.ir);
      low.ir.apply(tk.std.verifySSA);
      low.ir.apply(verifyMid);
      const ctx: { call(f: number, args: unknown[]): unknown[] } = { call: (f, args) => low.ir.run(low.names[f], args, ctx) as unknown[] };
      const wasm = (await V8.instantiate(encode(emitModule(low.shell, low.ir.clone()).module))).instance.exports;
      // the reference: the same function on the ign interpreter, called as JavaScript calls it
      const runtime = new HostRuntime(module);
      const reference = (runtime.newClosure(name, findContext(runtime, module, name)) as (...a: number[]) => unknown);
      for (const args of argLists) {
        const want = reference(...args);
        const exact = typeof want === 'number' && (want | 0) === want && !Object.is(want, -0);
        const onMid = attempt(() => (low.ir.run(name, args, ctx) as number[])[0]);
        const onWasm = attempt(() => wasm[name](...args));
        // an int32 result is returned by both, or both trap (a bail on the way: the caller would run the interpreter)
        assert.equal(onMid, onWasm, `${name}(${args}): mid ${onMid}, Wasm ${onWasm}`);
        if (onMid !== 'trap') assert.equal(onMid, want, `${name}(${args})`);
        if (!exact) assert.equal(onMid, 'trap', `${name}(${args}) is ${String(want)} in JavaScript: compiled code must not return a number`);
      }
    }
  });

function attempt(f: () => number): number | 'trap' {
  try {
    return f();
  } catch {
    return 'trap';
  }
}

/** the context a function of the program is closed over: made by running the program's top-level code */
function findContext(runtime: HostRuntime, module: ReturnType<typeof translate>['module'], name: string): unknown {
  // run the program once with a console that prints nothing; newClosure records each closure's context by function
  const seen = new Map<string, unknown>();
  const make = runtime.newClosure.bind(runtime);
  runtime.newClosure = (fn: string, context: unknown) => (seen.set(fn, context), make(fn, context));
  runtime.global = Object.create(globalThis, { console: { value: { log() {} } } });
  runtime.main();
  runtime.newClosure = make;
  void module;
  return seen.get(name);
}

test('the callee of a call is known from an immutable context slot: fib calls fib directly', () => {
  const low = lowerIntegers(translate(importProgram(fixture('fib.js').listing)).module);
  const calls = low.ir.fn('fib').values('call');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.attrs.func === low.names.indexOf('fib')));
});

test('what is not an integer function says why', () => {
  const low = lowerIntegers(translate(importProgram(fixture('objects.js').listing)).module);
  assert.deepEqual(low.names, []);
  assert.match(low.rejected.get('norm1')!, /get_named is outside the integer subset/);
});

test('provenance: a mid value traces back to the bytecode instruction it came from', () => {
  const low = lowerIntegers(translate(importProgram(fixture('sum.js').listing)).module);
  const add = low.ir.fn('sum').values('i32.add')[0];
  const lines = String(add.trace()).split('\n');
  assert.match(lines[0], /^mid +%\d+ = i32\.add/);
  assert.match(lines[1], /^tjs +%\d+ = checked_int32_add/);
  assert.match(lines[2], /^ign +%\d+ = add/);
  assert.match(lines[3], /^source +Add r0, \[1\] +sum@13$/);
});

// native code needs a C compiler and a machine one of the native backends targets
const NO_NATIVE = process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch) ? `no native backend for ${process.platform} ${process.arch}` : spawnSync(process.env['CC'] || 'cc', ['--version']).status !== 0 ? 'no C compiler' : false;

test('integer functions as native code: the same numbers, the same traps', { skip: NO_NATIVE }, () => {
  for (const [program, name, argLists] of CASES) {
    const low = lowerIntegers(translate(importProgram(fixture(program).listing)).module);
    const ctx: { call(f: number, args: unknown[]): unknown[] } = { call: (f, args) => low.ir.run(low.names[f], args, ctx) as unknown[] };
    const native = nativeModule(low);
    for (const args of argLists) assert.equal(attempt(() => native.call(name, args)), attempt(() => (low.ir.run(name, args, ctx) as number[])[0]), `${name}(${args})`);
  }
});

test('x86-64 branches on an overflow check with jo; with overflowBranches off, the sign test instead', () => {
  const low = lowerIntegers(translate(importProgram(fixture('overflow.js').listing)).module);
  optimizeMid(low.ir);
  const jumps = (overflowBranches: boolean) =>
    compileMid(low.shell, low.ir.clone(), { target: 'x64', overflowBranches })
      .asm.split('\n')
      .filter(l => /^\s+jn?o\s/.test(l)).length;
  // one per function: each has one checked add, sub or mul
  assert.equal(jumps(true), 8);
  assert.equal(jumps(false), 0);
});

