// A program that stops, moves and continues computes what it computes undisturbed, whatever engine it lands on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, Process, native, planStops, web } from '../src/index.ts';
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

  test(`${name}: at every request its native image is its WebAssembly image, and it finishes the same alternating`, { skip: NO_NATIVE }, () => {
    const { serve, output } = world();
    const other = world();
    const here = Process.start(guest, native, entry, args);
    const there = Process.start(guest, web, entry, args);
    while (here.request) {
      assert.deepEqual(decode(guest, here.image()), decode(guest, there.image()));
      answer(there, other.serve);
      answer(here, serve);
    }
    assert.deepEqual({ results: here.results, output }, expected);
    assert.equal(there.request, null);
    here.close();
    there.close();
    const moved = finish(native, (p, k) => Process.thaw(guest, k % 2 ? native : web, p.freeze()));
    assert.deepEqual({ results: moved.results, output: moved.output }, expected);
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
