// A program that stops, moves and continues computes what it computes undisturbed, whatever engine it lands on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Process, native, web } from '../src/index.ts';
import type { Open } from '../src/index.ts';
import { NO_NATIVE } from '@go-go-golems/ctk-run/instance';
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
    let here = Process.start(guest, native, entry, args);
    const there = Process.start(guest, web, entry, args);
    for (let k = 0; here.request; k++) {
      const image = here.freeze();
      assert.equal(Buffer.from(image).toString(), Buffer.from(there.image()).toString());
      answer(there, other.serve);
      here = Process.thaw(guest, k % 2 ? native : web, image);
      answer(here, serve);
    }
    assert.deepEqual({ results: here.results, output }, expected);
    assert.equal(there.request, null);
    here.close();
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
