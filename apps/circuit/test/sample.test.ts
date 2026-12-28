import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compiler, lowerSample } from '../src/index.ts';

// State and result addresses are byte offsets. No knob argument here:
// JavaScript cannot pass a v128, though the surrounding Wasm loop can.
test('one stereo sample reads both histories before committing', () => {
  const g = compiler({
    js: `let a = 0, b = 0;
      function tick(x) {
        "use kernel";
        const old = a;
        a = b + x;
        b = old;
        return [a, b];
      }`,
  });
  const { wasm, midText } = lowerSample(g.get('opt').kernel);
  const mod = new WebAssembly.Module(new Uint8Array(wasm));
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
  assert.match(midText, /v128.store/);
  const { memory, sample } = new WebAssembly.Instance(mod).exports;
  assert(memory instanceof WebAssembly.Memory);
  assert(typeof sample === 'function');
  const pair = new Float64Array(memory.buffer, 16, 8);
  pair.set([1, 10, 3, 30]);
  sample(16, 48, 2);
  assert.deepEqual([...pair], [5,32,1,10, 5,32,1,10]);
  sample(16, 48, -1);
  assert.deepEqual([...pair], [0,9,5,32, 0,9,5,32]);
});
