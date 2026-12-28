import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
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

// Use an independent Wasm declaration. Instantiation checks that the
// production signature matches. Only the caller owns the staging area.
function pairedCaller(kernel: WebAssembly.Exports) {
  const m = mid.program({
    mems: [{ limits: { min: 1, max: 1 } }],
    exports: [{ name: 'memory', kind: 'memory', index: 0 }],
  });
  const sample = m.importFunction('kernel', 'sample',
    ['i32', 'i32', 'f64', 'v128'], []);
  const run = m.declare('run', ['i32', 'i32', 'i32'], []);
  m.define(run, (b, state, out, ptr) => {
    const value = b['v128.load'](ptr, { offset: 0, align: 3 });
    b.call(state, out, b['f64.const'](0n), value,
      { func: sample, ty: '' });
    b.ret();
  });
  m.exportFunction('run', run);
  const wasm = wasmBinary(m.finish());
  const mod = new WebAssembly.Module(new Uint8Array(wasm));
  return new WebAssembly.Instance(mod, { kernel }).exports;
}

test('per-instance inputs keep their position after a dead input', () => {
  const g = compiler({ js: `let phase = 0;
    function tick(unused, step) {
      "use kernel";
      phase = phase + step;
      return phase;
    }` });
  const k = g.get('opt').kernel;
  for (const optimizeMid of [false, true]) {
    const perInstance = new Set(['step']);
    const { wasm, binding } = lowerSample(k,
      { perInstance, axis: 'voice', optimizeMid });
    const mod = new WebAssembly.Module(new Uint8Array(wasm));
    const kernel = new WebAssembly.Instance(mod).exports;
    const { memory, run } = pairedCaller(kernel);
    assert(memory instanceof WebAssembly.Memory);
    assert(kernel.memory instanceof WebAssembly.Memory);
    assert(typeof run === 'function');
    perInstance.clear();
    assert.equal(binding.axis, 'voice');
    assert.deepEqual(binding.inputs, [
      { key: 'unused', index: 0, type: 'f64', mode: 'shared' },
      { key: 'step', index: 1, type: 'v128', mode: 'perInstance' },
    ]);
    const phases = new Float64Array(kernel.memory.buffer, 16, 2);
    const steps = new Float64Array(memory.buffer, 32, 2);
    const result = new Float64Array(kernel.memory.buffer, 64, 2);
    phases.set([0, 10]);
    steps.set([2, 3]);
    run(16, 64, 32);
    assert.deepEqual([...result], [2, 13]);
    steps.set([5, -1]);
    run(16, 64, 32);
    assert.deepEqual([...result], [7, 12]);
    assert.deepEqual([...phases], [...result]);
  }
  const scalar = lowerSample(k);
  assert.deepEqual(scalar.binding.inputs.map(s => s.type), ['f64', 'f64']);
  assert.throws(() => lowerSample(k, { perInstance: new Set(['typo']) }),
    /unknown sample input typo/);
});

test('scalar sample uses one double per field and a scalar knob', () => {
  const g = compiler({ js: `let a = 0, b = 0;
    function tick(x) {
      "use kernel";
      a = b + x;
      b = a / FS;
      return [a, b];
    }` });
  const { wasm, binding } = lowerSample(g.get('opt').kernel, {
    shape: 'f64', axis: 'voice', perInstance: new Set(['x']),
  });
  assert.deepEqual(binding.knobs, ['fs']);
  assert.deepEqual(binding.stateNames, ['a', 'b']);
  const mod = new WebAssembly.Module(new Uint8Array(wasm));
  const { sample, memory } = new WebAssembly.Instance(mod).exports;
  assert(memory instanceof WebAssembly.Memory);
  assert(typeof sample === 'function');
  const data = new Float64Array(memory.buffer, 0, 6);
  data.set([0, 2, 0, 0, 17, 23]);
  sample(0, 16, 4, 2);
  assert.deepEqual([...data], [6, 3, 6, 3, 17, 23]);
});
