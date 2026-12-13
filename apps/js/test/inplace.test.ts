// inplace.test.ts — CTK-JS-021: corpus/inplace.js's profiled hot loops allocate nothing per iteration. It is compiled
// with its own training run's profile and a collection at every allocation (gc interval 1), as Wasm, so that the
// module's collection count is its allocation count; 2,000 iterations that boxed a double per iteration would make
// thousands. Before CTK-JS-021, R1's store_field boxed every double it stored (nbody: 858 collections), and a keyed
// store of a Smi into a double array bailed out at a site whose profile saw no HeapNumber, leaving the rest of the loop
// to the generic region, which boxes (navier-stokes: 74).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsImports, wasiHost } from '@go-go-golems/ctk-run/wasi';
import type { AnyValue, Block } from '@go-go-golems/compiler-toolkit';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { prepareWhole, compileSource, compileWhole, importProgram, recordProfile, runWhole, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';

const f = fixture('inplace.js');
const module = () => translate(importProgram(f.listing, f.source)).module;
const profile = recordProfile(module(), { write: () => {}, label: 'inplace' });

/** the program run as Wasm: what it printed and its collections */
function run(tierUpOnEntry: boolean): { stdout: string; collections: number } {
  const p = compileWhole(module(), { profile, tierUpOnEntry, gc: { interval: 1 } });
  assert.deepEqual([...p.rejected], []);
  const out: number[] = [];
  const host = wasiHost({ write: (fd: number, b: Uint8Array) => void (fd === 1 ? out.push(...b) : process.stderr.write(Buffer.from(b))) });
  const W = (globalThis as any).WebAssembly;
  const inst = new W.Instance(new W.Module(wasmBinary(prepareWhole(p))), { wasi_snapshot_preview1: jsImports(host) });
  host.bindBytes(() => new Uint8Array(inst.exports.memory.buffer));
  inst.exports._start();
  return { stdout: Buffer.from(out).toString('utf8'), collections: inst.exports.gc_count.value as number };
}

for (const tierUpOnEntry of [false, true])
  test(`inplace.js allocates nothing per iteration (tierUpOnEntry ${tierUpOnEntry})`, () => {
    const r = run(tierUpOnEntry);
    assert.equal(r.stdout, f.stdout);
    // the setup's allocations (the arrays, the bodies, their boxes, the runtime's own): 247 at CTK-JS-021; one box per
    // iteration would be 2,000 more (main before it: 40,247)
    assert.ok(r.collections < 1000, `${r.collections} allocations`);
  });

// Loads of double arrays at sites whose training run saw integers alone (lowerKeyedLoad's `double`). `mask` reads its
// elements only as int32s (crypto's am3, which is
// given its count too: a.length's inline cache has a returning miss of its own), `sum` as any value. Trained on integers, then run on arrays of doubles.
const kernels = `
function mask(a, n) {
  let s = 0;
  for (let i = 0; i < n; i++) s = (s + (a[i] & 255)) | 0;
  return s;
}
function sum(a) {
  let last;
  for (let i = 0; i < a.length; i++) last = [a[i]];
  return last[0];
}
function both(a) {
  let r = '';
  for (let k = 0; k < 40; k++) r = mask(a, a.length) + ' ' + sum(a) + ' ' + 1 / sum(a);
  console.log(r);
}
`;
const ints = `${kernels}both([1, 2, 300, 4]);`;
type Blk = Block<any>;
/** the blocks reached from b by one edge or more */
function reachable(b: Blk): Set<Blk> {
  const seen = new Set<Blk>();
  const todo = [b];
  while (todo.length) for (const to of todo.pop()!.succs as Blk[]) if (!seen.has(to)) (seen.add(to), todo.push(to));
  return seen;
}
const compiled = (source: string) => translate(compileSource(source).program).module;

test('a load read only as an int32, trained on integers, adds no call to its loop', () => {
  const m = compiled(ints);
  const p = compileWhole(m, { profile: recordProfile(m, { write: () => {}, label: 'ints' }) });
  const loads = (p.tjs.fns.find(f => f.name === 'mask')!.values() as AnyValue[]).filter(v => v.kind === 'keyed_load');
  const speculative = loads.filter(v => v.attrs.bail);
  assert.ok(speculative.length > 0 && speculative.every(v => !v.attrs.doubles), 'a speculative load that saw no double');
  // mask's two loops, speculative and generic, as the blocks that reach themselves: one has no call at all, so no path
  // that boxes or asks the runtime returns into it (crypto's am3 ran 20 % more instructions with one)
  const blocks = p.ir.fns.find(f => f.name === 'mask#direct')!.blocks as Blk[];
  const reach = new Map(blocks.map(b => [b, reachable(b)]));
  const loops = new Map<string, boolean>();
  for (const b of blocks)
    if (reach.get(b)!.has(b)) {
      const loop = blocks.filter(c => reach.get(b)!.has(c) && reach.get(c)!.has(b));
      loops.set(loop.map(c => blocks.indexOf(c)).join(), loop.some(c => (c.values() as AnyValue[]).some(v => v.kind === 'call' || v.kind === 'call_indirect')));
    }
  assert.deepEqual([...loops.values()].sort(), [false, true]);
});

test('loads trained on integers give the values of double arrays', () => {
  const trained = compiled(ints);
  const profile = recordProfile(trained, { write: () => {}, label: 'ints' });
  const cases = ['[1.5, 2, 300, 4]', '[1.5, 2, 300, 4.25]', '[0.5, -0]', '[0.5, NaN]', '[0.5, 4294967295]', '[0.5, , 7]', '[0.5, -2147483648]'];
  const source = kernels + cases.map(c => `both(${c});`).join('\n');
  const want: string[] = [];
  new Function('console', source)({ log: (x: string) => want.push(x) });
  const p = compileWhole(compiled(source), { profile });
  assert.deepEqual([...p.rejected], []);
  assert.equal(runWhole(p, 'wasm').stdout, `${want.join('\n')}\n`);
});
