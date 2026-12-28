import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compiler, lowerSample, ORIGINS, rootsOf } from '../src/index.ts';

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
  assert.deepEqual([...pair], [5, 32, 1, 10, 5, 32, 1, 10]);
  sample(16, 48, -1);
  assert.deepEqual([...pair], [0, 9, 5, 32, 0, 9, 5, 32]);
});

test('two helper calls retain both origins on one Mid product', () => {
  const js = `function square(t) { "use kernel"; return t*t; }
function tick(x) {
  "use kernel";
  const a = square(x);
  const b = square(x);
  return a+b;
}`;
  const g = compiler({ js, strictZero: true });
  const parsed = rootsOf(g.get('kernel')).out[0].args;
  const k = g.get('opt').kernel;
  const args = rootsOf(k).out[0].args;
  assert.equal(args[0], args[1]);
  const spans = ORIGINS.get(args[0])!;
  assert.deepEqual(spans.map(o => o.calls[1]), [
    'square@4:13', 'square@5:13',
  ]);
  assert(Object.isFrozen(spans));
  assert(spans.every(o => Object.isFrozen(o) && Object.isFrozen(o.calls)));
  assert.equal(ORIGINS.get(parsed[0])!.length, 1);
  assert.equal(ORIGINS.get(parsed[1])!.length, 1);
  const { origins, midText } = lowerSample(k);
  const product = origins.find(m => m.origins.length === 2)!;
  assert.deepEqual(product.origins, spans);
  assert(midText.includes(product.ref + ' = f64x2.mul'));
});

test('strict sample signs at cancellation match the JavaScript source', () => {
  const js = `function tick(x, y) {
    "use kernel";
    return [-(x-y), -x-y, x*0, x*1, x+0, x*(1/2.4)];
  }`;
  const g = compiler({ js, strictZero: true });
  const { wasm } = lowerSample(g.get('opt').kernel);
  const mod = new WebAssembly.Module(new Uint8Array(wasm));
  const { memory, sample } = new WebAssembly.Instance(mod).exports;
  assert(memory instanceof WebAssembly.Memory);
  assert(typeof sample === 'function');
  for (const [x, y] of [[1, 1], [-1, 1], [-0, 1], [0, -0]]) {
    sample(0, 0, x, y);
    const values = [-(x-y), -x-y, x*0, x*1, x+0, x*(1/2.4)];
    const actual: Float64Array = new Float64Array(
      memory.buffer, 0, 2 * values.length
    );
    assert.deepEqual([...actual], values.flatMap(v => [v, v]));
  }
});
