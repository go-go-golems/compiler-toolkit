// rtq-builtins.test.ts — the Number builtins of rtq phase 1 (rtq document §10.2), against the host on every engine:
// mid's interpreter, WebAssembly and native code (apps/wasm's backend and host), under each tagging. A grid of the values
// where Number semantics change (both Smi ranges' bounds, int32's, 2^53, -0, NaN, the infinities) and seeded random
// values; every integral operand is also tried boxed, as V8 makes HeapNumbers that hold integers.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { HeapView, LAYOUT, OddballKind, TAGGINGS, interpreterContext } from '../src/index.ts';
import type { OddballName } from '../src/index.ts';
import { GRID, NO_NATIVE, SPECS, buildProbeModule, checkAgainstHost, interpreterEngine, nativeEngine, operandLists, randomValues, wasmEngine } from './rtq-harness.ts';
import type { Engine } from './rtq-harness.ts';

const SEED = Number(process.env['CTK_JS_RTQ_SEED'] ?? 20261208);
const RANDOM = 400;

for (const tagging of Object.values(TAGGINGS)) {
  describe(`rtq builtins, ${tagging.name} tagging`, () => {
    const built = buildProbeModule(tagging);
    test('InitHeap writes the fixed objects as the host does, and the host reads the Oddballs back', () => {
      const ctx = interpreterContext(built.ir, built.names);
      built.ir.run('InitHeap', [], ctx);
      const host = new HeapView(new DataView(new ArrayBuffer(LAYOUT.allocationLimit)), tagging).init();
      const bytes = (dv: DataView) => [...new Uint8Array(dv.buffer, 0, LAYOUT.hostSpace)];
      assert.deepEqual(bytes(ctx.dv), bytes(host.dv));
      const want: Record<OddballName, unknown> = { undefined: undefined, null: null, true: true, false: false };
      for (const name of Object.keys(OddballKind) as OddballName[]) assert.equal(host.value(host.oddball(name)), want[name], name);
      assert.equal(host.value(host.number(-0)), -0);
    });
    const engines: [string, () => Engine, string | false][] = [
      ['interpreter', () => interpreterEngine(built), false],
      ['WebAssembly', () => wasmEngine(built), false],
      ['native', () => nativeEngine(built, tagging.name), NO_NATIVE],
    ];
    for (const [name, make, skip] of engines)
      test(`${name}: every builtin on the grid and on random values (seed ${SEED})`, { skip }, () => {
        const engine = make();
        const random = randomValues(SEED, RANDOM * 2);
        const pairs = Array.from({ length: RANDOM }, (_, i) => [random[2 * i], random[2 * i + 1]] as [number, number]);
        for (const s of SPECS) {
          // a spec whose operand filter left nothing would check nothing
          assert.ok(checkAgainstHost(engine, tagging, s, operandLists(s, tagging, GRID)) > 0, `${s.builtin}: no grid operands`);
          assert.ok(checkAgainstHost(engine, tagging, s, operandLists(s, tagging, random, pairs)) > 0, `${s.builtin}: no random operands`);
        }
      });
  });
}
