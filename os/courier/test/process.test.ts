// A program that stops, moves and continues computes what it computes undisturbed, whatever engine it lands on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Process, native, planStops, web } from '../src/index.ts';
import type { Open } from '../src/index.ts';
import { NO_NATIVE } from '@go-go-golems/ctk-run/instance';
import { assemble } from '../examples/programs.ts';
import { answer, cases } from './guests.ts';

for (const { name, guest, entry, args, world, expected } of cases) {
  /** runs to the end, with `move` applied at every request */
  const finish = (open: Open, move: (p: Process, k: number) => Process = p => p) => {
    const { serve, output } = world();
    let p = Process.start(guest, open, entry, args), k = 0;
    while (p.request) p = answer(move(p, k++), serve);
    const { results, counters } = p;
    p.close();
    return { results, output, stops: k, counters };
  };

  test(`${name}: it finishes as the original program does on the interpreter`, () => {
    const r = finish(web);
    assert.deepEqual({ results: r.results, output: r.output }, expected);
    assert.ok(r.stops > 1, 'it stops more than once');
    assert.equal(r.counters.stops, r.stops);
  });

  test(`${name}: thawed on a fresh engine at every request, it finishes the same`, () => {
    const r = finish(web, p => Process.thaw(guest, web, p.freeze()));
    assert.deepEqual({ results: r.results, output: r.output }, expected);
  });

  test(`${name}: at every request, native code that never moved and WebAssembly that never moved have one image`, { skip: NO_NATIVE }, () => {
    const [a, b] = [world(), world()];
    const here = Process.start(guest, native, entry, args), there = Process.start(guest, web, entry, args);
    while (here.request) {
      assert.equal(Buffer.from(here.image()).toString(), Buffer.from(there.image()).toString());
      answer(here, a.serve);
      answer(there, b.serve);
    }
    assert.deepEqual({ results: here.results, output: a.output }, expected);
    assert.deepEqual({ results: there.results, output: b.output }, expected);
    here.close();
  });

  test(`${name}: passed between native code and WebAssembly at every request, it finishes the same`, { skip: NO_NATIVE }, () => {
    const r = finish(native, (p, k) => Process.thaw(guest, k % 2 ? native : web, p.freeze()));
    assert.deepEqual({ results: r.results, output: r.output }, expected);
  });
}

test('a later stop writes only the frames made since the last one', () => {
  const { guest, entry, world } = cases.find(c => c.name === 'tree')!;
  const { serve } = world();
  const p = Process.start(guest, web, entry, [6]);
  // the first leaf is under six calls of tree; each later request is under the calls made since
  assert.deepEqual(p.counters, { entries: 1, stops: 1, frames: 7 });
  while (p.request) answer(p, serve);
  const nodes = 2 ** 7 - 1;
  assert.equal(p.counters.stops, nodes);
  // every call of tree is stopped in at most once per call it makes: far from depth times stops
  assert.ok(p.counters.frames < 3 * nodes, `${p.counters.frames} frames for ${nodes} stops at depth up to 6`);
});

test('a frozen process is over', () => {
  const { guest, entry, args } = cases[0];
  const p = Process.start(guest, web, entry, args);
  const image = p.freeze();
  assert.equal(p.request, null);
  assert.throws(() => p.reply(), /waits for nothing/);
  assert.throws(() => p.image(), /only a waiting process/);
  assert.throws(() => p.read(0, 0), /frozen or closed/);
  assert.deepEqual(Process.thaw(guest, web, image).request, { n: 1, op: 'os.suspend', args: [] });
});

test('a trap ends the process, and its replies must fit the request', () => {
  const { guest } = cases.find(c => c.name === 'tree')!;
  const p = Process.start(guest, web, 'tree', [1]);
  assert.throws(() => p.reply([]), /os.ask returns 1 values, not 0/);
  assert.ok(p.request, 'a refused reply changes nothing');
  // no base case below zero: the recursion never asks, and the engine's stack ends it
  assert.throws(() => Process.start(guest, web, 'tree', [-1]));
});

test('thousands of calls can wait, and one more than fit is a trap', { skip: NO_NATIVE }, async () => {
  // down(n) keeps n while down(n - 1) runs: two lanes a frame, 65,536 of them in the area
  const guest = planStops(await assemble('down', `(module (import "os" "ask" (func $ask (param i32) (result i32)))
    (func $down (export "down") (param i32) (result i32)
      (if (result i32) (i32.eqz (local.get 0)) (then (call $ask (i32.const 7)))
        (else (i32.add (local.get 0) (call $down (i32.sub (local.get 0) (i32.const 1))))))))`)).lower();
  const n = 5000, image = Process.start(guest, native, 'down', [n]).freeze();
  const p = Process.thaw(guest, web, image);
  assert.equal(p.counters.frames, 0);
  assert.deepEqual(p.reply([1]).results, [1 + n * (n + 1) / 2]);
  // a request's frame is its site, its argument and nothing kept: two lanes as well
  const full = Process.start(guest, native, 'down', [65_535]);
  assert.equal(full.counters.frames, 65_536);
  full.close();
  assert.throws(() => Process.start(guest, native, 'down', [65_536]));
});

test('the size of the memory can be kept across a request', async () => {
  const plan = planStops(await assemble('size', `(module (import "os" "suspend" (func $stop)) (memory 3)
    (func (export "size") (result i32) (memory.size) (call $stop)))`));
  assert.deepEqual(plan.describe().sites[0].keeps, [], 'it is a constant');
  assert.deepEqual(Process.start(plan.lower(), web, 'size').reply().results, [3]);
});

// The frames are in the same memory as the guest. It must not be able to tell: not at its end, not below its start, and
// not with an address that wraps.
const END = 65536;
const access: [string, (at: number) => string, string, number][] = [
  ['i32.load', at => `(i32.load (i32.const ${at}))`, '', 4],
  ['i32.load8_u with an offset', at => `(i32.load8_u offset=100 (i32.const ${at}))`, '', 101],
  ['i64.store', at => `(i64.store (i32.const ${at}) (i64.const -1))`, '(i32.const 0)', 8],
  ['v128.load', at => `(i32x4.extract_lane 0 (v128.load (i32.const ${at})))`, '', 16],
  ['memory.fill', at => `(memory.fill (i32.const ${at}) (i32.const 1) (i32.const 10))`, '(i32.const 0)', 10],
  ['memory.copy to', at => `(memory.copy (i32.const ${at}) (i32.const 0) (i32.const 10))`, '(i32.const 0)', 10],
  ['memory.copy from', at => `(memory.copy (i32.const 0) (i32.const ${at}) (i32.const 10))`, '(i32.const 0)', 10],
  ['memory.fill of nothing', at => `(memory.fill (i32.const ${at}) (i32.const 1) (i32.const 0))`, '(i32.const 0)', 0],
];
for (const [what, at, result, bytes] of access) test(`after a stop, ${what} works up to the end of the guest's memory and traps past it`, async () => {
  const guest = async (address: number) => planStops(await assemble('edge', `(module (import "os" "suspend" (func $stop)) (memory 1)
    (func (export "edge") (result i32) (call $stop) ${at(address)} ${result}))`)).lower();
  for (const open of NO_NATIVE ? [web] : [web, native]) {
    const inside = Process.start(await guest(END - bytes), open, 'edge');
    assert.equal(inside.reply().results!.length, 1);
    inside.close();
    for (const outside of [END - bytes + 1, END + 1, -1, -bytes - 1, -(16 * 65536), -(16 * 65536) + 8]) {
      const p = Process.start(await guest(outside), open, 'edge');
      assert.throws(() => p.reply(), `${what} at ${outside}`);
    }
  }
});

test('the last byte of memory belongs to the guest, and is in its image', async () => {
  const guest = planStops(await assemble('last', `(module (import "os" "suspend" (func $stop)) (memory 1) (data (i32.const 65535) "a")
    (func (export "last") (result i32) (i32.store8 (i32.const 65535) (i32.add (i32.load8_u (i32.const 65535)) (i32.const 1)))
      (call $stop) (i32.load8_u (i32.const 65535))))`)).lower();
  const p = Process.start(guest, web, 'last');
  assert.deepEqual([...p.read(65535, 1)], [98]);
  assert.throws(() => p.read(65535, 2), RangeError);
  p.write(65535, Uint8Array.of(99));
  assert.deepEqual(Process.thaw(guest, web, p.freeze()).reply().results, [99]);
});
