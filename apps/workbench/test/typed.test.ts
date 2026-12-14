import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adapterClient, serveAdapter, WorkerClient } from '@go-go-golems/ctk-workbench/worker';
import { unpackText } from '@go-go-golems/ctk-workbench';
import { buildWorkbench } from '../build/build.ts';
import { gatherTyped } from '../build/typed-projects.ts';
import { execute, typedAdapter } from '../src/typed/compiler.ts';

const [constants, strength, pressure] = gatherTyped();
const quiet = () => {};

test('Typed worker sends source, snapshots, decisions and RV32 lines without live IR', async () => {
  const channel = new MessageChannel();
  try {
    serveAdapter(async () => typedAdapter(), channel.port1 as unknown as Parameters<typeof serveAdapter>[1]);
    const worker = new WorkerClient(channel.port2 as unknown as ConstructorParameters<typeof WorkerClient>[0]);
    await worker.call('init');
    const client = adapterClient(worker);
    const { spec, files } = constants;
    const summary = await client.compile(files, spec.compile, quiet);
    assert.ok(summary.ok, JSON.stringify(summary.diagnostics));
    const output = await client.output('rv32', quiet);
    const image = summary.graph?.stages.find(s => s.name === 'image');
    assert.ok(image?.label);
    assert.equal(image.runs, 0);
    assert.equal(output.graph?.stages.find(s => s.name === 'image')?.runs, 1);
    assert.ok(output.graph?.stages.find(s => s.name === 'optimized')?.dependencies.includes('pipeline'));
    const source = execute(output.program as Record<string, string>);
    assert.match(source.engine, /Typed source/);
    const [{ args, result }] = source.results;
    assert.equal(result, (14 * args[0] + 9) | 0);
    const fold = output.experiment!.decisions!.find(d => d.facts?.result === 9)!;
    assert.equal(fold.occurrence, '4:fold');
    assert.match(fold.loc!, /^main\.typed:5:/);
    const ids = summary.trace.functions.poly.flatMap(s => s.ir?.lines.map(l => l.id) ?? []);
    const lines = output.trace.functions.poly[0].ir!.lines;
    const word = Object.entries(output.code!).find(([i, c]) => output.notes![Number(i)]?.loc?.startsWith('main.typed:5:')
      && c.values?.some(id => lines.some(l => l.id === id && l.from?.some(origin => ids.includes(origin)))));
    assert.ok(word, 'source, Typed and selected value connected to a real word');
    assert.ok(Object.values(output.code!).some(c => c.part === 'epilogue' && !c.values));
    assert.equal(output.symbols![output.index.poly].offset, 0);
    const edited = await client.compile(files, { ...spec.compile, options: { disabled: [fold.occurrence] } }, quiet);
    const after = await client.output('rv32', quiet);
    assert.equal(after.experiment!.passes.filter(p => p.status === 'reused').length, 4);
    assert.equal(edited.trace.stages.length, 3);
    assert.equal(edited.trace.functions.poly.some(s => s.occurrence === '4:fold'), false);
    assert.ok(!after.experiment!.decisions!.some(d => d.occurrence === fold.occurrence));
    assert.equal(fold.facts!.result, 9);
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
});

test('Typed sessions invalidate on source and trace edits, retain zero-step IR and reject stale output', async () => {
  const adapter = typedAdapter();
  const { files, spec } = constants;
  const run = async (source: Record<string, string>, options = {}, trace = ['*']) => {
    const result = await adapter.compile(source, { ...spec.compile, options, trace }, quiet);
    assert.ok(result.ok, JSON.stringify(result.diagnostics));
    return adapter.output('rv32', quiet);
  };
  const other = { ...files, 'other.typed': 'function twice(x: i32): i32 { return x + x; }' };
  await run(files);
  const output = await run(other);
  assert.ok(output.experiment!.passes.every(p => p.status === 'executed'));
  assert.ok(output.trace.functions.twice[0].ir!.lines.some(l => l.loc?.startsWith('other.typed:1:')));
  const selected = await run(other, {}, ['poly']);
  assert.deepEqual(Object.keys(selected.trace.functions), ['poly']);
  assert.ok(selected.experiment!.passes.every(p => p.status === 'executed'));
  const zero = await adapter.compile(files, { ...spec.compile, options: { pipeline: 'r0' } }, quiet);
  assert.equal(zero.trace.functions.poly.length, 1);
  assert.equal((await adapter.output('rv32', quiet)).experiment!.passes.length, 0);
  const bad = await adapter.compile({ 'main.typed': 'function unfinished(' }, spec.compile, quiet);
  assert.equal(bad.ok, false);
  assert.equal(bad.diagnostics[0].file, 'main.typed');
  await assert.rejects(adapter.output('rv32', quiet), /Compile Typed/);
});

test('Typed range facts, register intervals and call destinations belong to the current project', async () => {
  const adapter = typedAdapter();
  for (const { files, spec } of [strength, pressure]) {
    const summary = await adapter.compile(files, spec.compile, quiet);
    assert.ok(summary.ok, JSON.stringify(summary.diagnostics));
    const out = await adapter.output('rv32', quiet);
    const exp = out.experiment!;
    if (spec.id === 'strength') {
      assert.ok(exp.decisions!.some(d => d.fn === 'meter' && d.outcome === 'rewritten' && d.facts?.min === 0));
      assert.ok(exp.decisions!.some(d => d.fn === 'signed' && d.outcome === 'retained' && Number(d.facts?.min) < 0));
    } else {
      const intervals = exp.allocations!.registers!.find(r => r.fn === 'accum')!.intervals!;
      assert.ok(intervals.some(it => it.crossesCall));
      assert.ok(intervals.some(it => it.value && out.trace.functions.accum[0].ir!.lines.some(l => l.id === it.value)));
      assert.ok(Object.values(out.code!).some(c => c.target === out.index.step + 1));
    }
    const choices = exp.controls!.find(c => c.name === 'pipeline');
    assert.ok(choices?.kind === 'choice');
    for (const pipeline of Object.keys(choices.choices)) {
      const other = await adapter.compile(files, { ...spec.compile, options: { pipeline } }, quiet);
      assert.ok(other.ok, `${spec.id} ${pipeline}: ${JSON.stringify(other.diagnostics)}`);
      const variant = await adapter.output('rv32', quiet);
      assert.ok(variant.binary?.length);
    }
  }
});

test('the standalone Typed page packs the worker and corpus examples', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-typed-'));
  try {
    const { html } = await buildWorkbench({ typed: true, out: dir, log: quiet });
    const page = readFileSync(html, 'utf8');
    assert.match(page, /id="blob-worker"/);
    const examples = /id="blob-examples">([^<]+)/.exec(page)![1];
    assert.deepEqual(JSON.parse(await unpackText(examples)), gatherTyped());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
