// Step 2: the interpreter. Its oracle is node: a program interpreted from its imported bytecode prints what node
// printed when the bytecode was captured.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Console } from 'node:console';
import { Writable } from 'node:stream';
import { tk } from '@go-go-golems/compiler-toolkit';
import { HostRuntime, Ign, compileIntegers, importProgram, parseConstant, parseListing, translate, translateFunction, UnsupportedError } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';

/** run a translated program with a console that collects what it prints */
export function interpret(listing: string, compiled = false): { out: string; runtime: HostRuntime } {
  const { module, skipped } = translate(importProgram(listing));
  assert.deepEqual(skipped.map(s => s.error.message), []);
  module.apply(tk.std.verifySSA);
  let out = '';
  const sink = new Writable({
    write(chunk, _encoding, done) {
      out += chunk;
      done();
    },
  });
  const runtime = new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } }));
  if (compiled) runtime.compiled = compileIntegers(module);
  runtime.runMain(text => (out += text));
  return { out, runtime };
}

for (const program of PROGRAMS)
  test(`${program}: interpreted from node's bytecode, it prints what node printed`, () => {
    const c = fixture(program);
    assert.equal(interpret(c.listing).out, c.stdout);
  });

test('sum.js: registers are gone, the loop is two block parameters', () => {
  const { module } = translate(importProgram(fixture('sum.js').listing));
  const sum = module.fn('sum');
  assert.deepEqual(sum.blocks.map(b => b.name), ['entry', 'b0', 'b4', 'b11', 'b29']);
  assert.equal(sum.block('b4').params.length, 2);
  assert.deepEqual(sum.values().map(v => v.kind).filter(k => !['arg', 'jump'].includes(k)), ['context', 'smi', 'smi', 'lt', 'br', 'add', 'inc', 'ret']);
});

test('what cannot be translated is refused by name: a handler table, an inexact constant', () => {
  const sum = [...importProgram(fixture('sum.js').listing).functions.values()][1];
  const withTry = { ...sum, handlers: [{ from: 3, to: 17, handler: 17, prediction: 1, data: 0 }] };
  assert.throws(() => translateFunction(Ign.module(), withTry, { strict: false, root: withTry, functions: new Map() }), (e: unknown) => e instanceof UnsupportedError && /sum @3: its handler table: try, catch and finally/.test(e.message));
  // LdaConstant [0] of a number V8 printed with six digits
  const load = { ...sum.instrs[0], name: 'LdaConstant', types: ['Idx' as const], operands: [0] };
  const withConstant = { ...sum, instrs: [load, sum.instrs[sum.instrs.length - 1]], constants: [{ kind: 'inexact' as const, what: 'a number that is not integral (V8 prints six digits)', text: '<HeapNumber 0.333333>' }] };
  assert.throws(() => translateFunction(Ign.module(), withConstant, { strict: false, root: withConstant, functions: new Map() }), /LdaConstant \[0\]: the constant is a number that is not integral/);
  assert.equal(parseListing('no listing here').functions.length, 0);
  // CallRuntime of a runtime function this runtime does not implement
  const runtime = { ...sum.instrs[0], name: 'CallRuntime', types: ['RuntimeId' as const, 'RegList' as const, 'RegCount' as const], operands: [0, -7, 1], symbols: ['DefineClass'] };
  const withRuntime = { ...sum, instrs: [runtime, sum.instrs[sum.instrs.length - 1]] };
  assert.throws(() => translateFunction(Ign.module(), withRuntime, { strict: false, root: withRuntime, functions: new Map() }), /CallRuntime \[DefineClass\], r0-r0: the runtime function DefineClass is not implemented/);
  // an object literal whose boilerplate has properties: their values are not in the listing
  const literal = { ...sum.instrs[0], name: 'CreateObjectLiteral', types: ['Idx' as const, 'Idx' as const, 'Flag8' as const], operands: [0, 0, 41] };
  const withLiteral = { ...sum, instrs: [literal, sum.instrs[sum.instrs.length - 1]], constants: [parseConstant('0x1 <ObjectBoilerplateDescription[4]>')] };
  assert.throws(() => translateFunction(Ign.module(), withLiteral, { strict: false, root: withLiteral, functions: new Map() }), /CreateObjectLiteral \[0\], \[0\], #41: the literal's boilerplate/);
});

test('a listing that does not show whether the program is strict code is refused', () => {
  const listing = fixture('sum.js').listing;
  assert.equal(importProgram(listing).strict, false);
  assert.equal(importProgram(fixture('strict.js').listing).strict, true);
  assert.throws(() => importProgram(listing.replace(/^ - language_mode: .*\n/m, '')), /does not show whether the program is strict code/);
});

for (const program of PROGRAMS)
  test(`${program}: with its integer functions compiled, it still prints what node printed`, () => {
    const c = fixture(program);
    assert.equal(interpret(c.listing, true).out, c.stdout);
  });

test('compiled code runs first, and a bailout falls back to the interpreter', () => {
  // fib.js: the one call from the top level runs compiled, and so does the whole recursion under it
  const fib = interpret(fixture('fib.js').listing, true).runtime;
  assert.deepEqual([fib.compiledCalls, fib.bailouts, fib.calls.get('fib') ?? 0], [1, 0, 0]);
  // sum.js: sum(10) fits int32; sum(100000) overflows on the way, bails out, and the interpreter computes it
  const sum = interpret(fixture('sum.js').listing, true).runtime;
  assert.deepEqual([sum.compiledCalls, sum.bailouts, sum.calls.get('sum')], [1, 1, 1]);
});
