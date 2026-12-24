// compile.test.ts — the compiler from the outside: what a request
// computes, what a page can learn without compiling anything, and
// what crosses to a worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ck from '../src/index.ts';
import type { Net } from '../src/index.ts';
import { DEVICES, circuit } from './reference.ts';
import { EXAMPLES, settings } from './circuits.ts';

const filter = (R: number, C: number): Net => ({
  names: ['0', 'in', 'out'],
  parts: [
    { kind: 'V', a: 1, b: 0, v: (t: number) => Math.sin(t) },
    { kind: 'R', a: 1, b: 2, v: R },
    { kind: 'C', a: 2, b: 0, v: C },
  ],
});
const opts = { probe: ['out'] };

test('reading declarations and help compiles nothing', () => {
  const g = ck.compiler({ net: filter(1e3, 1e-7), opts });
  const outputs = g.stages().filter((s) => s.label !== undefined);
  assert.ok(outputs.map((s) => s.help().summary).every(Boolean));
  assert.ok(g.help().summary);
  assert.deepEqual(
    g.stages().map((s) => s.runs),
    g.stages().map(() => 0)
  );
});

test('a request computes what it depends on, once', () => {
  const g = ck.compiler({
    net: filter(1e3, 1e-7), opts,
    plane: true,
  });
  assert.match(g.get('glsl').source, /vec2 H\(vec2 s\)/);
  assert.match(g.get('wgsl').source, /@compute/);
  assert.equal(g.runs('kernel'), 1);
  assert.equal(g.runs('opt'), 1);
  assert.equal(g.runs('wasm'), 0);
});

test('a kernel over time, unless plane is true', () => {
  const net = filter(1e3, 1e-7);
  const kind = (plane?: any) =>
    ck.compiler({ net, opts, plane }).get('opt').kernel.shape.kind;
  assert.deepEqual([undefined, false, true].map(kind), [
    'time', 'time', 'plane',
  ]);
});

test('one kernel serves every circuit of the same structure', () => {
  const slow = filter(10e3, 1e-6);
  const fast = filter(1e3, 1e-8);
  const key = ck.structure(slow, opts);
  assert.equal(ck.structure(fast, opts), key);
  assert.notEqual(ck.structure(slow, { probe: ['in'] }), key);
  // compiled from one of them, at the settings of the other: a
  // corner frequency of 1 / 2πRC, where |H|² is a half
  const g = ck.compiler({ net: slow, opts, plane: true });
  const e = new ck.Engine(g.get('opt').kernel, g.get('wasm'));
  const [[[re], [im]]] = ck.respond(e, [ck.knobsOf(fast.parts)], {
    re: [0], im: [1 / (1e3 * 1e-8)],
  });
  assert.ok(Math.abs(re * re + im * im - 0.5) < 1e-6);
});

test('another diode, or the other way round, needs its own', () => {
  const key = (a: number, b: number, n: number) => {
    const net = filter(1e3, 1e-7);
    net.parts.push({ kind: 'D', a, b, v: { Is: 1e-9, n } });
    return ck.structure(net, opts);
  };
  const keys = [key(2, 0, 1.8), key(0, 2, 1.8), key(2, 0, 1.1)];
  assert.equal(new Set(keys).size, 3);
});

test('so does another control of a transconductance amplifier', () => {
  const key = (c: number, Is: number, n: number) => {
    const net = filter(1e3, 1e-7);
    const v = { Is, n };
    net.parts.push({ kind: 'A', a: 2, b: 0, p: 1, m: 2, c, v });
    return ck.structure(net, opts);
  };
  const keys = [
    key(1, 1e-14, 2), key(2, 1e-14, 2), key(1, 1e-13, 2),
    key(1, 1e-14, 1),
  ];
  assert.equal(new Set(keys).size, 4);
});

test('a transistor: its values are knobs, its wiring is not', () => {
  const key = (g: number, v: object, o = {}) => {
    const net = filter(1e3, 1e-7);
    net.parts.push({ kind: 'Q', a: 2, b: 0, g, v });
    return ck.structure(net, { ...opts, ...o });
  };
  const { npn } = DEVICES;
  assert.equal(key(1, npn), key(1, { ...npn, bf: 90 }));
  assert.notEqual(key(1, npn), key(2, npn));
  assert.notEqual(key(1, npn), key(1, { ...npn, p: true }));
  const folded = { live: () => false };
  assert.notEqual(
    key(1, npn, folded),
    key(1, { ...npn, bf: 90 }, folded)
  );
});

test('without voltages, a run starts where its kernel would', () => {
  const rails: [number, number] = [-2, 9];
  const net: Net = {
    names: ['0', 'in', 'a', 'b', 'c'],
    parts: [
      { kind: 'V', a: 1, b: 0, v: 'signal' },
      { kind: 'R', a: 1, b: 2, v: 1e3 },
      { kind: 'C', a: 2, b: 0, v: 1e-7, v0: 1.5 },
      { kind: 'C', a: 1, b: 2, v: 1e-7 },
      { kind: 'L', a: 2, b: 0, v: 1, i0: 1e-3 },
      { kind: 'D', a: 2, b: 0, v: { Is: 1e-9, n: 1.8 } },
      { kind: 'Q', a: 2, b: 0, g: 1, v: DEVICES.npn },
      // halfway between its rails, and where it says
      { kind: 'OA', a: 3, b: 0, p: 2, m: 3, rails },
      { kind: 'OA', a: 4, b: 0, p: 2, m: 3, rails, lag: 1, start: 1 },
    ],
  };
  const g = ck.compiler({ net, opts: { probe: ['c'] } });
  const { state, guess } = g.get('opt').kernel.shape;
  assert.deepEqual(state, [1.5, 0, 0, 0, 0, 1e-3, 1]);
  assert.deepEqual(guess, [0, 0, 0, 3.5, 1]);
  assert.deepEqual(ck.startOf(net.parts), { state, guess });
});

test('what a netlist lacks is refused by name', () => {
  const { npn } = DEVICES;
  const { va, ...rest } = npn;
  const [a, b] = [2, 0];
  for (const [part, why] of [
    [{ kind: 'M', a, b, v: 1 }, 'M3: there is no part of kind M'],
    [{ kind: 'R', a, b: 7, v: 1 }, 'R3: its end b is at no node'],
    [{ kind: 'R', a, b }, 'R3: it lacks its value v'],
    [{ kind: 'X', a, b, p: 1, v: 2 }, 'X3: its end m is at no node'],
    [{ kind: 'Q', a, b, v: npn }, 'Q3: its end g is at no node'],
    [
      { kind: 'Q', a, b, g: 1, v: rest },
      'Q3: it lacks the number va (Early voltage)',
    ],
    [
      { kind: 'D', a, b, v: { Is: 1e-9 } },
      'D3: it lacks the number n (ideality)',
    ],
    [
      { kind: 'A', a, b, p: 1, m: 0, v: { Is: 1e-14, n: 2 } },
      'A3: its end c is at no node',
    ],
    [
      { kind: 'A', a, b, p: 1, m: 0, c: 1, v: { Is: 1e-14 } },
      'A3: it lacks the number n (ideality)',
    ],
    [{ kind: 'R', a, b, v: 1, probe: 'x' }, 'no node is called x'],
  ] as [any, string][])
    for (const plane of [false, true] as any[]) {
      const net = filter(1e3, 1e-7);
      net.parts.push(part);
      const opts = { probe: [part.probe ?? 'out'] };
      const g = ck.compiler({ net, opts, plane });
      assert.throws(() => g.get('kernel'), { message: why });
    }
});

test('for a small signal, a stage is linear around its rest', () => {
  const fs = 48000;
  const n = fs / 10;
  const w = 2 * Math.PI * 1000;
  const size = 1e-4;
  for (const name of [
    'diodes in the feedback of an op amp',
    'a transistor that clips in its own feedback',
    'a fuzz of two germanium transistors',
    'a pair with a mirror',
    'a field-effect transistor as a resistor',
    'two field-effect stages',
    'two triodes in a row',
    'two pentodes in turn',
    'a volume set by a current',
    'two integrators in a loop',
    'a follower that its input speeds up, on a soft supply',
  ]) {
    const c = circuit();
    c.V('in', '0', () => 0);
    const out = EXAMPLES[name].build(c, settings(EXAMPLES[name])[0]);
    const net = c.net();
    const at = net.names.indexOf(out);
    const knobs = ck.knobsOf(net.parts);
    const opts = { probe: net.names.slice(1) };
    const g = ck.compiler({ net, opts });
    const slow = new ck.Engine(g.get('opt').kernel, g.get('wasm'));
    const run = (V0: (t: number) => number, o: ck.SimOptions) =>
      ck.simulate(slow, [knobs], { V0 }, o).out[0];
    // steps of 1000 s, for the voltages at which it rests
    const o = { fs: 1e-3, n: 60, method: 'be' } as const;
    const rest = [0, ...run(() => 0, o).map((y) => y.at(-1)!)];
    const from = [ck.startOf(net.parts, rest)];
    const y = run((t) => size * Math.sin(w * t), { fs, n, from })[at - 1];
    // the last fifty periods against a sine and a cosine
    const seen = [Math.sin, Math.cos].map((wave) => {
      let sum = 0;
      for (let i = n / 2; i < n; i++)
        sum += (y[i] - rest[at]) * wave((w * i) / fs);
      return (4 * sum) / n / size;
    });
    const p = ck.compiler({ net, opts: { probe: [out] }, plane: true });
    const plane = new ck.Engine(p.get('opt').kernel, p.get('wasm'));
    const slopes = ck.slopesOf(net.parts, rest);
    // steps of the trapezoidal rule stand for a higher frequency
    const im = [2 * fs * Math.tan(w / fs / 2)];
    const all = { ...knobs, ...slopes };
    const [H] = ck.respond(plane, [all], { re: [0], im });
    const miss = Math.hypot(seen[0] - H[0][0], seen[1] - H[1][0]);
    assert.ok(miss < 1e-3 * Math.hypot(...seen), `${name}: ${miss}`);
  }
});

test('the key follows the voltage source selected for AC analysis', () => {
  const net = filter(1e3, 1e-7);
  net.parts.push({ kind: 'V', a: 2, b: 0, v: 1 });
  const first = ck.structure(net, opts);
  const last = ck.structure(net, { ...opts, source: 3 });
  assert.notEqual(first, last);
  net.parts[0].ac = 0;
  assert.equal(ck.structure(net, opts), last);
  assert.equal(ck.structure(net, { ...opts, source: 0 }), first);
});

test('what is folded in is part of the key', () => {
  const net = filter(1e3, 1e-7);
  const key = (o: object) => ck.structure(net, { ...opts, ...o });
  const all = [
    {},
    { fixed: { fs: 48000 } },
    { fixed: { fs: 96000 } },
    { fixed: { fs: 48000, q: 1 } },
    { leak: 0 },
    { named: true },
    { source: 1 },
    { axis: true },
    { currents: () => false },
  ].map(key);
  assert.equal(new Set(all).size, all.length, all.join('\n'));
  // an op amp's gain and a resistor's proof are in the code too
  const amp = (A: number, lo?: number) =>
    ck.structure(
      {
        names: net.names,
        parts: [
          ...net.parts,
          { kind: 'R', a: 1, b: 0, v: 1, lo },
          { kind: 'OA', a: 2, b: 0, p: 1, m: 2, rails: [-1, 1], A },
        ],
      },
      opts
    );
  assert.notEqual(amp(1e5), amp(1e4));
  assert.notEqual(amp(1e5, 1), amp(1e5));
  assert.equal(amp(1e5, 1), amp(1e5, 2));
});

test('a value runs as rarely as it can', () => {
  const net = filter(1e3, 1e-7);
  net.parts.push({ kind: 'D', a: 2, b: 0, v: { Is: 1e-9, n: 1.8 } });
  // a volume control that does not load the diode
  net.names.push('buffer', 'wiper');
  net.parts.push(
    { kind: 'OA', a: 3, b: 0, p: 2, m: 3 },
    { kind: 'R', a: 3, b: 4, v: 1e3, as: 'upper' },
    { kind: 'R', a: 4, b: 0, v: 1e3, as: 'lower' }
  );
  const g = ck.compiler({ net, opts: { probe: ['wiper'] } });
  const at = (name: string) =>
    ck.LEVELS[g.get('listing').find((l) => l.name === name)!.level];
  // the resistor's conductance, the slope of the diode, and the
  // output, which Newton's loop has no use for
  assert.equal(at('g_upper'), 'knob');
  assert.equal(at('g_D3'), 'try');
  assert.equal(at('v_wiper'), 'after');
});

test('exp, log and sin are right to the last digits', () => {
  const { NUM, exp, log, sin } = ck.algebra;
  const last = (y: number, want: number) =>
    Math.abs(y - want) / Math.max(1e-300, Math.abs(want)) / 2 ** -52;
  for (let i = -690; i <= 690; i += 0.37) {
    assert.ok(last(exp(NUM, i), Math.exp(i)) < 3, `exp ${i}`);
    const x = Math.exp(i);
    assert.ok(last(log(NUM, x), Math.log(x)) < 3, `log ${x}`);
    // the angle loses digits before its sine is taken
    const d = Math.abs(sin(NUM, i) - Math.sin(i));
    const room = 1e-15 + 1e-16 * Math.abs(i);
    assert.ok(d < room, `sin ${i}: ${d}`);
  }
});

test('a request and its answer cross to a worker', () => {
  const net = structuredClone(ck.portable(filter(1e3, 1e-7)));
  const c = structuredClone(ck.compileFor({ net, opts }));
  const e = new ck.Engine(c, c);
  e.set({ fs: 48000, q: 1 });
  e.input(0).fill(1);
  e.run(1);
  // one backward Euler step towards 1 V
  const h = 1 / 48000;
  assert.ok(Math.abs(e.output(0)[0] - h / (h + 1e-4)) < 1e-9);
});

test('a request keeps all that its kernel depends on', () => {
  for (const [name, example] of Object.entries(EXAMPLES)) {
    const c = circuit();
    c.V('in', '0', () => 0);
    const o = { probe: [example.build(c, settings(example)[0])] };
    const net = c.net();
    const sent = structuredClone(ck.portable(net));
    assert.equal(ck.structure(sent, o), ck.structure(net, o), name);
  }
});

test('two sources that disagree are refused', () => {
  const net: Net = {
    names: ['0', 'x'],
    parts: [
      { kind: 'V', a: 1, b: 0, v: 1 },
      { kind: 'V', a: 1, b: 0, v: 2 },
    ],
  };
  assert.throws(
    () => ck.timeKernel(net, { probe: ['x'] }),
    ck.Singular
  );
});
