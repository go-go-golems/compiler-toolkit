// compile.test.ts — the compiler from the outside: what a request
// computes, what a page can learn without compiling anything, and
// what crosses to a worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ck from '../src/index.ts';
import type { Net } from '../src/index.ts';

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
