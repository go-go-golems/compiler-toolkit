import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeArray, verifyArrays } from '../src/world/arrays.ts';
import { World } from '../src/world/world.ts';

test('array verification walks displacement once and rejects corrupt layout fields', () => {
  const w = new World(), h = w.heap;
  h.scope(keep => {
    const v = keep(makeArray(w, [3], 'T', { adjustable: true, fillPointer: 1 }));
    const b = keep(makeArray(w, [2], 'T', { displacedTo: v, offset: 1 }));
    const nothing = keep(makeArray(w, [5], 'NIL'));
    const bits = keep(makeArray(w, [2, 0], 'BIT'));
    const check = () => verifyArrays(h, [b, v, nothing, bits]);
    check();
    for (const [field, value, reason] of [
      [0, b, /circular/], [1, 2n, /incompatible/], [2, 8n, /descriptor/],
      [3, 4n, /incompatible/], [4, 6n, /fill/], [5, w.t, /number/],
    ] as const) {
      const old = h.get(b, field);
      h.set(b, field, value);
      assert.throws(check, reason);
      h.set(b, field, old);
    }
    check();
  });
});
