// the worker protocol: calls answered in order, progress notes, errors, binaries transferred
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapterClient, serveAdapter, WorkerClient } from '@go-go-golems/ctk-workbench/worker';
import type { CompilerAdapter, CompileSummary } from '@go-go-golems/ctk-workbench';

test('serveAdapter answers a WorkerClient over a MessageChannel', async () => {
  const ch = new MessageChannel();
  const order: string[] = [];
  const adapter: CompilerAdapter = {
    name: 'fake',
    targets: [{ id: 'wasm', title: 'Wasm', about: '', runs: true }],
    async compile(files, spec, progress) {
      progress('half');
      order.push('compile');
      await new Promise(r => setTimeout(r, 20));
      return { ok: true, ms: 1, diagnostics: [], trace: { stages: [], functions: {} }, functions: Object.keys(files).map(name => ({ name, size: 1 })), files: [], stats: { n: spec.sources.length } } as CompileSummary;
    },
    async output(target) {
      order.push('output');
      if (target !== 'wasm') throw new Error(`no target ${target}`);
      return { target, text: 'x', binary: new Uint8Array([0, 97, 115, 109]), trace: { stages: [], functions: {} }, ms: 1, index: {} };
    },
    async lineage() {
      throw new Error('nothing kept');
    },
    async file(path) {
      return path === 'a' ? 'A' : null;
    },
  };
  serveAdapter(async init => {
    assert.deepEqual(init, { libc: 'packed' });
    return adapter;
  }, ch.port1 as unknown as Parameters<typeof serveAdapter>[1]);
  const w = new WorkerClient(ch.port2 as unknown as ConstructorParameters<typeof WorkerClient>[0]);
  const info = await w.call<{ name: string }>('init', [{ libc: 'packed' }]);
  assert.equal(info.name, 'fake');
  const a = adapterClient(w);
  const notes: string[] = [];
  const spec = { sources: ['f'], include: [], defines: {}, target: 'wasm', optimize: true, trace: [], options: {} };
  // the output call waits for the compile before it (calls run in order)
  const [s, o] = await Promise.all([a.compile({ f: 'x' }, spec, n => notes.push(n)), a.output('wasm', () => {})]);
  assert.deepEqual(order, ['compile', 'output']);
  assert.deepEqual(notes, ['half']);
  assert.equal(s.stats.n, 1);
  assert.deepEqual([...o.binary!], [0, 97, 115, 109]);
  await assert.rejects(a.output('x64', () => {}), /no target x64/);
  await assert.rejects(a.lineage('mid', 'f', '%1'), /nothing kept/);
  assert.equal(await a.file('a'), 'A');
  ch.port1.close();
  ch.port2.close();
});
