// generic-builtins.test.ts — the generic builtins of runtime/generic.rtq (CTK-JS-002 design-doc/02 §4.3), against the
// host on every engine: mid's interpreter, WebAssembly and native code, under each tagging. Their operands are any value
// of the number world: the Number grid of rtq-harness (boxed and not), seeded random values, and the four oddballs.
// The remainder of doubles (Float64Mod, musl's fmod on the bits) is checked through GenericModulus on every pair.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { CLASS_MAPS, GLOBAL, ABORT, HEAP_NUMBER_MAP, RuntimeModule, TAGGINGS, check, compileRtq, interpreterContext, parse, runtimeSources } from '../src/index.ts';
import { GENERIC_SPECS, GRID, NO_NATIVE, buildProbeModule, checkAgainstHost, interpreterEngine, nativeEngine, operandLists, randomValues, wasmEngine } from './rtq-harness.ts';
import type { Engine } from './rtq-harness.ts';

const RUNTIME = runtimeSources();
/** fmod's own edges: subnormal dividends and divisors (the significand normalized by a loop), quotients of many bits,
 * results that come out subnormal, exact multiples (a zero of the dividend's sign) */
const TINY = Number.MIN_VALUE;
const FMOD_PAIRS: [number, number][] = [
  [7 * TINY, 2 * TINY], [-7 * TINY, 2 * TINY], [2.5e-310, 3e-320], [-2.5e-310, 7e-315], [1e-300, 3 * TINY], [1e308, TINY],
  [1e308, 3e-308], [5.5, 2.5e-310], [2 ** -1022, 3 * TINY], [2 ** -1021, 2 ** -1022 + TINY], [1e300, 1e-300], [-1e300, 7],
  [6, 3], [-6, 3], [6.75, 0.25], [-0.5, 0.25], [2 ** 60 + 2 ** 8, 3], [1e21, 1e-5], [123456789.125, 1e-3], [Math.PI, Math.E],
  // the integer path (CTK-JS-013 §3.1): two positive int32s, at its edges and just outside them (0, -0, a negative
  // dividend, 2^31, a fraction), each also as a HeapNumber operand (operandLists boxes integers)
  [1, 1], [1, 2147483647], [2147483647, 1], [2147483647, 2147483646], [2147483646, 2147483647], [1000003, 97], [7, 9],
  [0, 5], [-0, 5], [-7, 3], [7, -3], [2147483648, 7], [7, 2147483648], [7.5, 2], [7, 2.5], [4294967296, 3],
];
const SEED = Number(process.env['CTK_JS_RTQ_SEED'] ?? 20261209);

for (const tagging of Object.values(TAGGINGS))
  describe(`generic builtins, ${tagging.name} tagging`, () => {
    const built = buildProbeModule(tagging, m => void compileRtq(RUNTIME, m), GENERIC_SPECS);
    const engines: [string, () => Engine, string | false][] = [
      ['interpreter', () => interpreterEngine(built), false],
      ['WebAssembly', () => wasmEngine(built), false],
      ['native', () => nativeEngine(built, `generic-${tagging.name}`), NO_NATIVE],
    ];
    for (const [name, make, skip] of engines)
      test(`${name}: every generic builtin agrees with the host, oddballs among the operands (seed ${SEED})`, { skip }, () => {
        const engine = make();
        const random = randomValues(SEED, 600);
        const pairs = Array.from({ length: 300 }, (_, i) => [random[2 * i], random[2 * i + 1]] as [number, number]);
        for (const s of GENERIC_SPECS) {
          assert.ok(checkAgainstHost(engine, tagging, s, operandLists(s, tagging, GRID)) > 0, s.builtin);
          assert.ok(checkAgainstHost(engine, tagging, s, operandLists(s, tagging, random, pairs)) > 0, s.builtin);
        }
        const mod = GENERIC_SPECS.find(s => s.builtin === 'GenericModulus')!;
        assert.ok(checkAgainstHost(engine, tagging, mod, operandLists(mod, tagging, [], FMOD_PAIRS)) > 0);
      });
  });

test('a typeswitch tells a class with a fixed map from other heap objects by its map', () => {
  const m = new RuntimeModule();
  compileRtq(RUNTIME, m);
  const { ir } = m.finish();
  ir.apply(tk.std.verifySSA);
  // ToNumber: Smi, then HeapNumber's map, then Oddball's, then the rest (an abort)
  const consts = ir
    .fn('ToNumber')
    .values()
    .filter(v => v.kind === 'i64.const')
    .map(v => Number(v.attrs.value));
  assert.ok(consts.includes(CLASS_MAPS.HeapNumber) && consts.includes(CLASS_MAPS.Oddball), `${consts}`);
  assert.equal(CLASS_MAPS.HeapNumber, HEAP_NUMBER_MAP);
  // a class that a program extends has no fixed map: its objects may have the subclass's, so its cases test the range
  // of instance types of the class and its subclasses (CTK-JS-003: rtq phase 3)
  const sources = [...RUNTIME, { file: 'sub.rtq', source: 'class Sub extends Oddball { extra: int32; }' }];
  const c = check(sources.map(s => parse(s.file, s.source)));
  const odd = c.classes.get('Oddball')!;
  assert.deepEqual([odd.types.first, odd.types.last], [odd.types.own, c.classes.get('Sub')!.types.own]);
  const tests = [...c.tests.entries()].filter(([k]) => k.pos.file === 'generic.rtq' && k.name === 'o').map(([, t]) => t);
  assert.ok(tests.some(t => t !== null && typeof t === 'object' && 'range' in t && t.range[0] === odd.types.first && t.range[1] === odd.types.last), JSON.stringify(tests));
});

test('an operand that is not a number or an oddball aborts, with the reason in the global abort', () => {
  const m = new RuntimeModule();
  compileRtq(RUNTIME, m);
  // a probe that hands GenericAdd the meta map, a heap object of a kind the number world does not have
  m.builtin('AddMap', [], [m.tagged], rt => rt.ret(rt.call('GenericAdd', rt.taggedConst(CLASS_MAPS.Map), rt.taggedConst(0))));
  const { ir, names } = m.finish();
  const ctx = interpreterContext(ir, names, m);
  assert.throws(() => ir.run('AddMap', [], ctx), /unreachable/);
  assert.equal(ctx.globals[GLOBAL.abort].value, ABORT.notNumberOrOddball);
});
