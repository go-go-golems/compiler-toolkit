// circuits.test.ts — every example circuit, at every setting, on
// every target. Against the reference simulator: voltages within
// the tolerance at which Newton's method stops. Among themselves,
// the interpreter, the JavaScript text, scalar Wasm and each lane
// of SIMD Wasm: the same bits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ck from '../src/index.ts';
import { circuit } from './reference.ts';
import { EXAMPLES, settings, signal } from './circuits.ts';

const FS = 48000;
const N = 1200;
const INPUT = Float64Array.from({ length: N }, (_, i) =>
  signal(i / FS)
);
const FREQS = Array.from(
  { length: 61 },
  (_, i) => 20 * 1000 ** (i / 60)
);

type Knobs = Record<string, number>;

const bits = (x: ArrayLike<number>, n = x.length) =>
  new BigUint64Array(Float64Array.from(x).buffer, 0, n);

/** the largest |a − b|, as a part of the largest |b| */
const off = (
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  floor = 1e-3
) => {
  let d = 0;
  let top = floor;
  for (let i = 0; i < b.length; i++) {
    d = Math.max(d, Math.abs(a[i] - b[i]));
    top = Math.max(top, Math.abs(b[i]));
  }
  return d / top;
};

const at = (net: ck.Net) => ({
  knobs: ck.knobsOf(net.parts),
  from: ck.startOf(net.parts),
});

const wasm = (e: ck.Engine, nets: ck.Net[], n = N, over = 1) => {
  const all = nets.map(at);
  return ck.simulate(
    e,
    all.map((a) => a.knobs),
    { V0: signal },
    { fs: FS, n, over, from: all.map((a) => a.from) }
  ).out.map(([y]) => y);
};

/** the text that a person reads, run: one step, then the rest */
const text = (k: ck.Kernel, net: ck.Net, n: number) => {
  const { knobs, from } = at(net);
  const run = ck.compileJS(k);
  const state = Float64Array.from(from.state);
  const guess = Float64Array.from(from.guess);
  const out = new Float64Array(n);
  const step = (a: number, b: number, q: number) =>
    run(
      b - a,
      { ...knobs, fs: FS, q },
      state,
      guess,
      [INPUT.subarray(a, b)],
      [out.subarray(a, b)]
    );
  step(0, 1, 1);
  step(1, n, 2);
  return out;
};

const interpreted = (k: ck.Kernel, net: ck.Net, n: number) => {
  const { knobs, from } = at(net);
  const it = new ck.Interp(k);
  Object.assign(it.knob, knobs, { fs: FS, q: 1 });
  it.state = from.state;
  it.guess = from.guess;
  return Float64Array.from({ length: n }, (_, i) => {
    const [y] = it.step({ V0: INPUT[i] });
    it.knob.q = 2;
    return y;
  });
};

for (const [name, example] of Object.entries(EXAMPLES)) {
  const all = settings(example).map((knobs: Knobs) => {
    const c = circuit();
    c.V('in', '0', signal);
    const out = example.build(c, knobs);
    return { knobs, c, out, net: c.net() };
  });
  const opts = { probe: [all[0].out] };
  const linear = all[0].net.parts.every(
    (e) =>
      e.kind !== 'D' && e.kind !== 'A' && e.g === undefined && !e.rails
  );

  test(`${name}, over time`, () => {
    const kernels = new Map<string, any>();
    let before: { key: string; net: ck.Net; y: Float64Array } | undefined;
    let pairs = 0;
    for (const { knobs, c, out, net } of all) {
      const say = JSON.stringify(knobs);
      const key = ck.structure(net, opts);
      if (!kernels.has(key)) {
        const g = ck.compiler({ net, opts });
        const k = g.get('opt').kernel;
        kernels.set(key, {
          k,
          one: new ck.Engine(k, g.get('wasm')),
          two: new ck.Engine(k, g.get('simd')),
        });
      }
      const { k, one, two } = kernels.get(key);
      const [y] = wasm(one, [net]);
      const probe = [out];
      const limit = linear ? 1e-10 : 1e-6;
      const want = c.run({ fs: FS, n: N, probe }).out[out];
      assert.ok(off(y, want) < limit, `${say}: ${off(y, want)}`);
      // three steps for every sample that is kept
      const o = { fs: FS, n: 200, over: 3 };
      const [y3] = wasm(one, [net], o.n, o.over);
      const want3 = c.run({ ...o, probe }).out[out];
      assert.ok(off(y3, want3) < limit, `${say}, 3 steps`);
      assert.deepEqual(bits(text(k, net, 300)), bits(y, 300), say);
      assert.deepEqual(
        bits(interpreted(k, net, 30)),
        bits(y, 30),
        say
      );
      // this setting in one lane, the one before it in the other
      if (before?.key === key) {
        const [a, b] = wasm(two, [before.net, net]);
        assert.deepEqual(bits(a), bits(before.y), say);
        assert.deepEqual(bits(b), bits(y), say);
        pairs++;
      }
      before = { key, net, y };
    }
    assert.ok(pairs);
  });

  test(`${name}, over frequency`, () => {
    const g = ck.compiler({ net: all[0].net, opts, plane: true });
    const k = g.get('opt').kernel;
    const im = FREQS.map((f) => 2 * Math.PI * f);
    const s = { re: im.map(() => 0), im };
    const one = new ck.Engine(k, g.get('wasm'));
    const two = new ck.Engine(k, g.get('points'));
    const four = new ck.Engine(
      k,
      ck.lower(k, { shape: 'f32x4', pack: 'points' })
    );
    const runs = all.map(({ knobs, c, out, net }) => {
      const say = JSON.stringify(knobs);
      const { volts } = c.rest();
      const kn = {
        ...ck.knobsOf(net.parts),
        ...ck.slopesOf(net.parts, volts),
      };
      const by = (e: ck.Engine) => {
        const [[re, i]] = ck.respond(e, [kn], s);
        return im.flatMap((_, j) => [re[j], i[j]]);
      };
      const got = by(one);
      const far = off(got, c.ac(FREQS, out, volts).flat());
      // the reference measures slopes by differences
      assert.ok(far < (linear ? 1e-10 : 1e-5), `${say}: ${far}`);
      assert.deepEqual(bits(by(two)), bits(got), say);
      return { say, got, short: by(four) };
    });
    // 24 bits do not reach far below the loudest setting: a volume
    // knob at zero leaves what two large numbers differ by
    const loud = Math.max(...runs.flatMap((q) => q.got.map(Math.abs)));
    for (const { say, got, short } of runs) {
      const far = off(short, got, loud / 1000);
      const limit = linear ? 2e-5 : 2e-4;
      assert.ok(far < limit, `${say}, 32 bits: ${far}`);
    }
  });
}
