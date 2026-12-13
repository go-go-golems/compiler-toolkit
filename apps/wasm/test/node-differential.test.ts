// The interpreter against node's own WebAssembly on sizes the spec scripts never reach: a funcref table of 2^20 entries
// and table.copy over all of it, forwards, backwards (overlapping both ways) and in place. The spec's table_copy script
// works on tables of 30 entries; a copy that spread its entries into a call's arguments passed it and failed here (PR #5
// review: "call stack exhausted" from 200,000 entries on node's default stack, from 1,000,000 with --stack-size=4000).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compile.ts';
import { instantiate } from '@go-go-golems/ctk-run';
import { Trap } from '@go-go-golems/ctk-mid';
import { wasm, I } from './asm.ts';

/** node's own engine: the tsconfig's lib (es2022) has no WebAssembly types, so the little this test uses */
const WA = (globalThis as unknown as {
  WebAssembly: {
    instantiate(bytes: Uint8Array): Promise<{ instance: { exports: Record<string, (...a: number[]) => number> } }>;
    RuntimeError: new (message?: string) => Error;
  };
}).WebAssembly;

const N = 1 << 20;
/** f0..f2 return 10..12; copy(d, s, n) is table.copy; probe(i) calls entry i (a trap for a null entry) */
const mod = wasm({
  types: [[[], ['i32']], [['i32'], ['i32']], [['i32', 'i32', 'i32'], []]],
  funcs: [
    { type: 0, body: [I.i32(10)] },
    { type: 0, body: [I.i32(11)] },
    { type: 0, body: [I.i32(12)] },
    { type: 2, body: [I.get(0), I.get(1), I.get(2), I['table.copy']], export: 'copy' },
    { type: 1, body: [I.get(0), I.call_indirect(0)], export: 'probe' },
  ],
  table: N,
  elems: [[0, [0, 1, 2]], [N >> 1, [1, 2]], [N - 3, [2, 1, 0]]],
});

const PROBES = [0, 1, 2, 3, 4, 5, (N >> 1) - 1, N >> 1, (N >> 1) + 1, (N >> 1) + 2, (N >> 1) + 3, N - 6, N - 5, N - 4, N - 3, N - 2, N - 1];

const outcome = (f: () => unknown): string => {
  try {
    return String(f());
  } catch (e) {
    if (e instanceof Trap || e instanceof WA.RuntimeError) return 'trap';
    throw e;
  }
};

test('table.copy over a table of 2^20 entries: the interpreter gives what node gives', async () => {
  const ours = instantiate(compile(mod));
  const theirs = (await WA.instantiate(mod)).instance.exports;
  const copies: [d: number, s: number, n: number][] = [
    [0, 0, N], // in place
    [1, 0, N - 1], // overlapping, to higher indices: copied from the end
    [0, 2, N - 2], // overlapping, to lower indices: copied from the start
    [N >> 1, 0, N >> 1], // the lower half over the upper one
    [3, N - 3, 3],
    [0, 1, N], // out of bounds: a trap, and nothing written
  ];
  for (const [d, s, n] of copies) {
    const what = `table.copy(${d}, ${s}, ${n})`;
    const done = (f: () => unknown) => outcome(() => (f(), 'ok'));
    assert.equal(done(() => ours.invoke('copy', [d, s, n])), done(() => theirs.copy!(d, s, n)), what);
    const a = PROBES.map(i => outcome(() => ours.invoke('probe', [i])[0]));
    const b = PROBES.map(i => outcome(() => theirs.probe!(i)));
    assert.deepEqual(a, b, `entries after ${what}`);
  }
});
