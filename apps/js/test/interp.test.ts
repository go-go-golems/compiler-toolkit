// Step 2: the interpreter. Its oracle is node: a program interpreted from its imported bytecode prints what node
// printed when the bytecode was captured.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ign, ProfileRecorder, importProgram, parseConstant, parseListing, readProfile, translate, translateFunction, UnsupportedError, writeProfile } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';
import { interpret } from './interpret.ts';

// with a feedback recorder (CTK-JS-014): recording changes nothing a program does, and its profile reads back as written
for (const program of PROGRAMS)
  test(`${program}: interpreted from node's bytecode (recording a profile), it prints what node printed`, () => {
    const c = fixture(program);
    let rec: ProfileRecorder | null = null;
    assert.equal(interpret(c.listing, false, rt => (rec = ProfileRecorder.on(rt)), { source: c.source }).out, c.stdout);
    const p = rec!.finish();
    assert.deepEqual(readProfile(writeProfile(p)), p);
  });

test('sum.js: registers are gone, the loop is two block parameters', () => {
  const { module } = translate(importProgram(fixture('sum.js').listing));
  const sum = module.fn('sum');
  assert.deepEqual(sum.blocks.map(b => b.name), ['entry', 'b0', 'b4', 'b11', 'b29']);
  assert.equal(sum.block('b4').params.length, 2);
  assert.deepEqual(sum.values().map(v => v.kind).filter(k => !['arg', 'jump'].includes(k)), ['context', 'smi', 'smi', 'lt', 'br', 'add', 'inc', 'ret']);
});

test('what cannot be translated is refused by function, offset and reason: each kind of refusal', () => {
  const sum = [...importProgram(fixture('sum.js').listing).functions.values()][1];
  // a try range that does not end before its handler (V8 never lays one out so)
  const withTry = { ...sum, handlers: [{ from: 3, to: 17, handler: 9, prediction: 1, data: 0 }] };
  assert.throws(() => translateFunction(Ign.module(), withTry, { strict: false, root: withTry, functions: new Map() }), (e: unknown) => e instanceof UnsupportedError && /sum @3: its handler table: the range 3…17 does not end before its handler 9/.test(e.message));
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
  // one instruction before the function's Return, with these constants: refused with this message
  const refused = (instr: Partial<(typeof sum.instrs)[0]>, constants: (typeof sum.constants)[0][], message: RegExp): void => {
    const f = { ...sum, instrs: [{ ...sum.instrs[0], ...instr }, sum.instrs[sum.instrs.length - 1]], constants };
    assert.throws(() => translateFunction(Ign.module(), f, { strict: false, root: f, functions: new Map() }), (e: unknown) => e instanceof UnsupportedError && message.test(e.message));
  };
  const twoByte = parseConstant('0x1 <String[2]: u#\\x2713x>');
  // a bytecode with no translation
  refused({ name: 'CreateMappedArguments', types: [], operands: [] }, [], /^sum @0: CreateMappedArguments: no translation yet$/);
  // a property name, and a regular expression's pattern, that the listing does not give exactly
  refused({ name: 'GetNamedProperty', types: ['Reg', 'Idx', 'Idx'], operands: [3, 0, 0] }, [twoByte], /^sum @0: GetNamedProperty a0, \[0\], \[0\]: its name is a two-byte string/);
  refused({ name: 'CreateRegExpLiteral', types: ['Idx', 'Idx', 'Flag16'], operands: [0, 0, 0] }, [twoByte], /^sum @0: CreateRegExpLiteral \[0\], \[0\], #0: its pattern is a two-byte string/);
  // a transfer of control the translator does not know: a generator's resumption switch
  refused({ name: 'SwitchOnGeneratorState', types: ['Reg', 'Idx', 'UImm'], operands: [-7, 0, 0] }, [], /^sum @0: SwitchOnGeneratorState r0, \[0\], \[0\]: a jump the translator does not know$/);
});

test('a listing that does not show whether the program is strict code is refused', () => {
  const listing = fixture('sum.js').listing;
  assert.equal(importProgram(listing).strict, false);
  assert.equal(importProgram(fixture('strict.js').listing).strict, true);
  assert.throws(() => importProgram(listing.replace(/^ - language_mode: .*\n/m, '')), /does not show whether the program is strict code/);
});

for (const program of PROGRAMS)
  test(`${program}: with its functions compiled (WebAssembly), it still prints what node printed`, () => {
    const c = fixture(program);
    assert.equal(interpret(c.listing, 'wasm', undefined, { source: c.source }).out, c.stdout);
  });

test('compiled code runs first: the int32 version, and the generic version where it bails out', () => {
  // fib.js: the one call from the top level runs the int32 version, and so does the whole recursion under it
  const fib = interpret(fixture('fib.js').listing, 'wasm');
  assert.deepEqual([fib.runtime.compiledCalls, fib.runtime.bailouts, fib.runtime.calls.get('fib') ?? 0, fib.tier!.stats.int32Calls], [1, 0, 0, 1]);
  // sum.js: sum(10) fits int32; sum(100000) overflows on the way, bails out, and the generic version computes it
  const sum = interpret(fixture('sum.js').listing, 'wasm');
  assert.deepEqual([sum.runtime.compiledCalls, sum.runtime.bailouts, sum.runtime.calls.get('sum') ?? 0], [2, 0, 0]);
  assert.deepEqual([sum.tier!.stats.int32Calls, sum.tier!.stats.genericCalls, Object.fromEntries(sum.tier!.stats.int32Bailouts)], [1, 1, { sum: 1 }]);
});

test('an int32 version that keeps bailing out is tried a bounded number of times, then the generic version', () => {
  // bailouts.js: scaled(i) leaves int32 for every i; square(i * 500) from i = 93 on, and square(46341)
  const { out, runtime: rt, tier } = interpret(fixture('bailouts.js').listing, 'wasm');
  assert.equal(out, fixture('bailouts.js').stdout);
  assert.equal(tier!.maxInt32Bailouts, 3);
  // scaled: three bailouts, then every call goes straight to the generic version; square: 92 int32 calls, then three
  // bailouts (i = 93, 94, 95), then the generic version for the rest, square(46340) included, which would have fit.
  // Nothing runs on the interpreter but the top level.
  assert.deepEqual(Object.fromEntries(tier!.stats.int32Bailouts), { scaled: 3, square: 3 });
  assert.deepEqual([tier!.stats.int32Calls, tier!.stats.genericCalls, rt.compiledCalls, rt.bailouts, rt.calls.get('scaled') ?? 0, rt.calls.get('square') ?? 0], [92, 110, 202, 0, 0, 0]);
  // without the bound, every call of scaled tries the int32 version first
  const { out: unbounded, tier: all } = interpret(fixture('bailouts.js').listing, 'wasm', (_, t) => (t!.maxInt32Bailouts = Infinity));
  assert.equal(unbounded, fixture('bailouts.js').stdout);
  assert.deepEqual(Object.fromEntries(all!.stats.int32Bailouts), { scaled: 100, square: 9 });
  assert.deepEqual([all!.stats.int32Calls, all!.stats.genericCalls], [93, 109]);
});
