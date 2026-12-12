// inplace.test.ts — CTK-JS-021: corpus/inplace.js's profiled hot loops allocate nothing per iteration. It is compiled
// with its own training run's profile and a collection at every allocation (gc interval 1), as Wasm, so that the
// module's collection count is its allocation count; 2,000 iterations that boxed a double per iteration would make
// thousands. Before CTK-JS-021, R1's store_field boxed every double it stored (nbody: 858 collections), and a keyed
// store of a Smi into a double array bailed out at a site whose profile saw no HeapNumber, leaving the rest of the loop
// to the generic region, which boxes (navier-stokes: 74).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsImports, wasiHost } from '@go-go-golems/ctk-wasm/wasi';
import { buildWasm, compileWhole, importProgram, recordProfile, translate } from '../src/index.ts';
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
  const inst = new W.Instance(new W.Module(buildWasm(p).bytes), { wasi_snapshot_preview1: jsImports(host) });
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
