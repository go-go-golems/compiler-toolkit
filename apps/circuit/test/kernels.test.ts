// kernels.test.ts — each JavaScript kernel runs twice, as the
// JavaScript it is and compiled. The compiled code may differ from
// Math.exp and friends in the last digits. Among themselves the
// interpreter, the JavaScript text, scalar Wasm and SIMD Wasm agree
// bit for bit. Then the sources that have to be refused, with the
// reason.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ck from '../src/index.ts';
import { CORNERS, KERNELS, REFUSED } from './kernels.ts';

const FS = 48000;
const N = 3000;
const BLOCK = 1000;

const signal = Float64Array.from(
  { length: N },
  (_, i) =>
    0.8 * Math.sin(i * 0.03)
    + 0.3 * Math.sin(i * 0.41 + 1)
    + (i % 700 === 0 ? 1 : 0)
);

type Knobs = Record<string, number>;

/** the source as a plain function, with a way to turn its knobs */
function host(source: string, k: ck.Kernel) {
  const knobs = k.shape.knobs
    .filter((q) => q.key !== 'fs')
    .map((q) => `if ('${q.key}' in o) ${q.key} = o.${q.key};`);
  return new Function(
    'FS',
    `${source}
    return { tick: ${k.fn.slice(2)}, set(o) { ${knobs.join(' ')} } };`
  )(FS) as {
    tick: (...x: number[]) => number | number[];
    set: (o: Knobs) => void;
  };
}

const bits = (x: ArrayLike<number>) =>
  new BigUint64Array(Float64Array.from(x).buffer);

for (const [name, source] of Object.entries(KERNELS)) {
  const g = ck.compiler({ js: source }, BLOCK);

  // the middle of every knob, and a quarter of the way up
  const settings = (k: ck.Kernel): Knobs[] => {
    const middle = Object.fromEntries(
      k.shape.knobs.map((q) => [q.key, q.value])
    );
    const other = k.shape.knobs
      .filter((q) => q.lo !== undefined)
      .map((q) => [q.key, q.lo! + 0.27 * (q.hi! - q.lo!)]);
    return [middle, { ...middle, ...Object.fromEntries(other) }];
  };

  test(`${name}: compiled, it does what the source does`, () => {
    const { kernel } = g.get('opt');
    const sets = settings(kernel);
    const { inputs, outputs } = kernel.shape;
    const js = host(source, kernel);
    const e = new ck.Engine(kernel, g.get('wasm'));
    const text = ck.compileJS(kernel);
    const it = new ck.Interp(kernel);
    const state = Float64Array.from(kernel.shape.state);
    for (let at = 0; at < N; at += BLOCK) {
      // the knobs move between blocks
      const knobs = sets[(at / BLOCK) % 2];
      const x = signal.subarray(at, at + BLOCK);
      const y = outputs.map(() => new Float64Array(BLOCK));
      js.set(knobs);
      e.set(knobs);
      Object.assign(it.knob, knobs);
      inputs.forEach((_, j) => e.input(j).set(x));
      it.state = Array.from(e.state);
      e.run(BLOCK);
      text(
        BLOCK,
        { ...knobs, fs: FS },
        state,
        [],
        inputs.map(() => x),
        y
      );
      outputs.forEach((_, j) =>
        assert.deepEqual(bits(y[j]), bits(e.output(j)), 'text')
      );
      x.forEach((v, i) => {
        const want = [js.tick(...inputs.map(() => v))].flat();
        want.forEach((w, j) => {
          const d = Math.abs(e.output(j)[i] - w);
          assert.ok(
            d < 1e-9 * Math.max(1, Math.abs(w)),
            `sample ${at + i}: ${e.output(j)[i]} for ${w}`
          );
        });
        if (i >= 60) return;
        const row = Object.fromEntries(inputs.map((q) => [q, v]));
        assert.deepEqual(
          bits(it.step(row)),
          bits(outputs.map((_, j) => e.output(j)[i])),
          'interpreter'
        );
      });
    }
  });

  test(`${name}: two settings in two lanes`, () => {
    const { kernel } = g.get('opt');
    const sets = settings(kernel);
    const e = new ck.Engine(kernel, g.get('wasm'));
    const e2 = new ck.Engine(kernel, g.get('simd'));
    kernel.shape.inputs.forEach((_, j) =>
      e2.input(j).set(signal.subarray(0, BLOCK))
    );
    sets.forEach((knobs, lane) => e2.set(knobs, lane));
    e2.run(BLOCK);
    sets.forEach((knobs, lane) => {
      e.reset();
      e.set(knobs);
      kernel.shape.inputs.forEach((_, j) =>
        e.input(j).set(signal.subarray(0, BLOCK))
      );
      e.run(BLOCK);
      const mine = Array.from(
        { length: BLOCK },
        (_, i) => e2.output(0)[2 * i + lane]
      );
      assert.deepEqual(bits(mine), bits(e.output(0)));
    });
  });
}

for (const [name, [source, inputs]] of Object.entries(CORNERS))
  test(`as in JavaScript: ${name}`, () => {
    const g = ck.compiler({ js: source });
    const { kernel } = g.get('opt');
    const js = host(source, kernel);
    const e = new ck.Engine(kernel, g.get('wasm'));
    e.input(0).set(inputs);
    e.run(inputs.length);
    inputs.forEach((x, i) => {
      const want = js.tick(x) as number;
      const got = e.output(0)[i];
      const near =
        Math.abs(got - want) <= 1e-13 * Math.max(1, Math.abs(want));
      assert.ok(
        Object.is(got, want) || near,
        `${x}: ${got}, and JavaScript has ${want}`
      );
    });
  });

test('% leaves what JavaScript leaves, to the last bit', () => {
  const g = ck.compiler({
    js: `function tick(a, c) { 'use kernel'; return a % c; }`,
  });
  const e = new ck.Engine(g.get('opt').kernel, g.get('wasm'));
  e.input(0)[0] = 1;
  e.input(1)[0] = Number.MAX_VALUE;
  e.run(1);
  assert.equal(e.output(0)[0], 1 % Number.MAX_VALUE);
  let seed = 7;
  const r = () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0)
    / 2 ** 32;
  const wide = () => (r() - 0.5) * 2 ** Math.floor(r() * 40 - 12);
  for (let k = 0; k < 40; k++) {
    const c = Array.from({ length: 1000 }, wide);
    // half of them a hair away from a multiple
    const a = c.map((x) =>
      r() < 0.5
        ? wide()
        : x * Math.round(wide()) * (1 + (r() - 0.5) * 2 ** -51)
    );
    e.input(0).set(a);
    e.input(1).set(c);
    e.run(1000);
    a.forEach((x, i) =>
      assert.equal(
        e.output(0)[i] + 0,
        (x % c[i]) + 0,
        `${x} % ${c[i]}`
      )
    );
  }
});

test('% with a constant one step above a power of two', () => {
  // log2 rounds to -20, but multiplying this divisor by 3 rounds too.
  const divisor = 2 ** -20 * (1 + Number.EPSILON);
  const g = ck.compiler({
    js: `function tick(x) { 'use kernel'; return x % ${divisor}; }`,
  });
  const e = new ck.Engine(g.get('opt').kernel, g.get('wasm'));
  const x = 3 * divisor;
  e.input(0).set([x, -x]);
  e.run(2);
  assert.equal(e.output(0)[0], x % divisor);
  assert.equal(e.output(0)[1], -x % divisor);
});

for (const [name, [source, reason]] of Object.entries(REFUSED))
  test(`refused, with its line: ${name}`, () => {
    assert.throws(
      () => ck.kernelFrom(source),
      (e) =>
        e instanceof ck.KernelError
        && e.line > 0
        && e.message.includes(reason)
    );
  });
