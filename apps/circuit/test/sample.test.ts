import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pairedCaller } from './sample-caller.ts';
import {
  compiler, lowerSample, ORIGINS, rootsOf, sampleSchedule,
} from '../src/index.ts';
import type { SampleTrial } from '../src/index.ts';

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

const points: SampleTrial = {
  axis: 'point', perInstance: ['x', 'y'], packing: 'trial', ordered: [],
  copies: [
    { steps: 1, accesses: [
      { allocation: 'out', start: 0, end: 16, mode: 'write' },
    ] },
    { steps: 1, accesses: [
      { allocation: 'out', start: 16, end: 32, mode: 'write' },
    ] },
  ],
};

test('schedule preserves point coordinates and rejects a carried edge', () => {
  const k = compiler({ js: `function tick(x, y) {
    "use kernel";
    return [2*x + 10, 2*y - 1];
  }` }).get('opt').kernel;
  const g = sampleSchedule(k, points);
  const stage = g.stages().get('decision');
  assert.match(stage.help().detail!, /point/);
  assert.match(stage.help({ fn: 'move' }).detail!, /move/);
  assert(g.stages().every(s => !s.runs));
  assert(g.get('variation').some(v => v.instance && v.time));
  const d = stage.get();
  assert.equal(d.pair, 1);
  assert.deepEqual(d.singles, []);
  assert.equal(g.runs('pair'), 0);
  const { wasm } = g.get('pair')!;
  const mod = new WebAssembly.Module(new Uint8Array(wasm));
  const kernel = new WebAssembly.Instance(mod).exports;
  const { memory, run } = pairedCaller(kernel, ['v128', 'v128']);
  assert(memory instanceof WebAssembly.Memory);
  assert(kernel.memory instanceof WebAssembly.Memory);
  assert(typeof run === 'function');
  new Float64Array(memory.buffer).set([1, 4, 2, 3]);
  run(0, 32, 0);
  const out = new Float64Array(kernel.memory.buffer, 32, 4);
  assert.deepEqual([...out], [12, 18, 3, 5]);
  assert.equal(g.runs('single'), 0);

  const smooth = compiler({ js: `let last = 0;
    function tick(x, y) {
      "use kernel";
      last = last + (x-last)/2;
      return last;
    }` }).get('opt').kernel;
  g.set('kernel', smooth);
  assert.match(stage.get().reason!, /history/);
  assert.equal(g.get('pair'), null);
  const one = g.get('single')!;
  const ordered = new WebAssembly.Module(new Uint8Array(one.wasm));
  const scalar = new WebAssembly.Instance(ordered).exports;
  assert(typeof scalar.sample === 'function');
  assert(scalar.memory instanceof WebAssembly.Memory);
  scalar.sample(0, 8, 1, 2);
  scalar.sample(0, 16, 4, 3);
  assert.deepEqual([...new Float64Array(scalar.memory.buffer, 8, 2)],
    [0.5, 2.25]);
});

test('schedule includes suffix cost, ownership and ordered effects', () => {
  const k = compiler({ js: `let phase = 0;
    function tick(x) {
      "use kernel";
      phase = phase + x;
      return phase;
    }` }).get('opt').kernel;
  const a = { ...points.copies[0], steps: 5 };
  const b = { ...points.copies[1], steps: 3 };
  const voices: SampleTrial = {
    axis: 'voice', perInstance: ['x'], packing: 'estimate', ordered: [],
    copies: [a, b],
  };
  const g = sampleSchedule(k, voices);
  assert.equal(g.get('decision').pair, 0);
  // Unit costs where one paired step costs as much as a single step.
  // Three paired steps save three units before setup and a slower tail.
  const cost = { single: 1, pair: 1, tail: 2, setup: 1 };
  g.set('trial', { ...voices, cost });
  assert.equal(g.get('decision').pair, 0); // exact tie
  g.set('trial', { ...voices, cost: { ...cost, setup: 0 } });
  const d = g.get('decision');
  assert.deepEqual(d.estimate, { ordered: 8, paired: 7 });
  assert.equal(d.pair, 3);
  assert.deepEqual(d.singles, [{ copy: 0, first: 3, steps: 2 }]);
  const compiled = g.get('pair')!;
  assert.equal(compiled.binding.shape, 'f64x2');
  assert.equal(g.get('single')!.binding.shape, 'f64');

  const trial = { ...voices, packing: 'trial' } as const;
  g.set('trial', { ...trial, copies: [b, a] });
  assert.equal(g.get('pair'), compiled);
  assert.deepEqual(g.get('decision').singles,
    [{ copy: 1, first: 3, steps: 2 }]);
  g.set('trial', { ...trial, ordered: ['shared generator'] });
  assert.equal(g.get('decision').reason, 'shared generator');
  assert.equal(g.get('pair'), null);
  g.set('trial', { ...trial, copies: [a, a] });
  assert.match(g.get('decision').reason!, /overlapping access to out/);
  g.set('trial', { ...trial, copies: [a, { ...b, steps: 0 }] });
  assert.deepEqual(g.get('decision').singles,
    [{ copy: 0, first: 0, steps: 5 }]);
  g.set('trial', { ...trial, packing: 'off', perInstance: [] });
  assert.equal(g.get('binding').inputs[0].type, 'f64');
  assert.equal(g.get('pair'), null);
  if (false) {
    // @ts-expect-error a clock axis is not independent
    g.set('trial', { ...trial, axis: 'time' });
  }
});

test('point batches load distinct samples and broadcast only knobs', () => {
  const g = compiler({ strictZero: true, js: `
    let dy = 0; // @knob -4096 .. 4096
    function tick(x, y) {
      "use kernel";
      return [x, y + dy];
    }` }, 4);
  for (const name of ['wasm', 'points'] as const) {
    const { wasm, layout } = g.get(name);
    const { memory, run } = new WebAssembly.Instance(
      new WebAssembly.Module(new Uint8Array(wasm))
    ).exports;
    assert(memory instanceof WebAssembly.Memory);
    assert(typeof run === 'function');
    const a = new Float64Array(memory.buffer);
    a[layout.knobs / 8] = 6.5;
    a.set([1, 2, -0, 0], layout.in[0] / 8);
    a.set([3, 4, 5, 0], layout.in[1] / 8);
    run(4);
    const read = (i: number) => [...a.subarray(
      layout.out[i] / 8, layout.out[i] / 8 + 3
    )];
    assert.deepEqual(read(0), [1, 2, -0]);
    assert.deepEqual(read(1), [9.5, 10.5, 11.5]);
  }
});
