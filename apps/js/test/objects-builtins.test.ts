// objects-builtins.test.ts — the object model of runtime/maps.rtq, objects.rtq and elements.rtq (CTK-JS-004
// design-doc/01 §7.1) against a model on the host, on mid's interpreter and WebAssembly: random sequences of keyed
// stores and deletes on objects and arrays (named keys enough to pass the 128-field limit, element indices dense,
// sparse and past the gap that makes elements a dictionary), each followed by VerifyObject; then every key read back
// and compared with the model.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fieldOffset, root } from '../src/index.ts';
import type { HeapView } from '../src/index.ts';
import { imageModule, onInterpreter, onWasm, place } from './image-harness.ts';
import type { Running } from './image-harness.ts';
import { rng } from './rng.ts';

const built = imageModule();
const CHECKS = !!process.env['TK_CHECKS'];
const smi = (n: number): bigint => BigInt(n) << 32n;

test('first write to a short pre-sized array reserves only its length and leaves holes', () => {
  const r = onInterpreter(built);
  const a = r.call('JSNewArray', []) as bigint;
  const capacity = () => {
    const h = r.heap();
    const el = h.dv.getBigInt64(h.address(a) + fieldOffset('JSObject', 'elements'), true);
    return h.dv.getInt32(h.address(el) + fieldOffset('FixedArrayBase', 'length'), true);
  };
  r.call('ArraySetLength', [a, smi(3)]);
  assert.equal(capacity(), 0);
  r.call('JSSetKeyed', [a, smi(0), a]);
  assert.equal(capacity(), 3);
  assert.equal(r.call('JSGetKeyed', [a, smi(0)]), a);
  assert.equal(r.call('HasOwnElement', [a, 1]), 0);
  r.call('JSSetKeyed', [a, smi(1), smi(42)]);
  assert.equal(r.call('HasOwnElement', [a, 1]), 1);
  assert.equal(r.call('HasOwnElement', [a, 2]), 0);
  assert.equal(r.call('VerifyObject', [a]), 1);
});

for (const [engine, make] of [['interpreter', onInterpreter], ['WebAssembly', onWasm]] as const)
  describe(`objects on ${engine}`, () => {
    const run: Running = make(built);
    const name = (s: string) => run.call('Internalize', [place(run, (h: HeapView) => h.string(s))]) as bigint;
    const keys = Array.from({ length: 140 }, (_, i) => name(`k${i}`));
    const undef = BigInt(root('undefined'));
    const rounds = engine === 'interpreter' || CHECKS ? 4 : 16;

    test('random stores and deletes keep every object consistent and read back as the model says', () => {
      const r = rng(4004);
      for (let round = 0; round < rounds; round++) {
        const isArray = round % 2 === 1;
        const o = run.call(isArray ? 'JSNewArray' : 'JSNewObject', isArray ? [] : [0]) as bigint;
        const named = new Map<number, number>();
        const elements = new Map<number, number>();
        const steps = engine === 'interpreter' || CHECKS ? 60 : 200;
        for (let s = 0; s < steps; s++) {
          const op = r.int(10);
          const v = r.int(1000);
          if (op < 4) {
            const k = r.int(round % 4 < 2 ? 20 : 140);
            run.call('JSSetKeyed', [o, keys[k], smi(v)]);
            named.set(k, v);
          } else if (op < 7) {
            const i = r.pick([0, 1, 2, 3, r.int(16), r.int(64), 2000 + r.int(3000)]);
            run.call('JSSetKeyed', [o, smi(i), smi(v)]);
            elements.set(i, v);
          } else if (op < 9 && named.size) {
            const k = r.pick([...named.keys()]);
            run.call('JSDelete', [o, keys[k], 1]);
            named.delete(k);
          } else if (elements.size) {
            const i = r.pick([...elements.keys()]);
            run.call('JSDelete', [o, smi(i), 1]);
            elements.delete(i);
          }
          assert.equal(run.call('VerifyObject', [o]), 1, `round ${round} step ${s}`);
        }
        for (let k = 0; k < keys.length; k++) assert.equal(run.call('JSGetKeyed', [o, keys[k]]), named.has(k) ? smi(named.get(k)!) : undef, `k${k}`);
        for (const i of [0, 1, 2, 3, 15, 63, 2500, 4999]) assert.equal(run.call('JSGetKeyed', [o, smi(i)]), elements.has(i) ? smi(elements.get(i)!) : undef, `[${i}]`);
        if (isArray) {
          const length = run.call('JSGetKeyed', [o, name('length')]) as bigint;
          assert.ok(Number(length >> 32n) >= Math.max(0, ...[...elements.keys()].map(i => i + 1)), 'length');
        }
      }
    });
  });
