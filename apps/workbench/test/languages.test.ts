import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryKV, ProjectStore } from '@go-go-golems/ctk-workbench';
import { adapterClient, serveAdapter, WorkerClient } from '@go-go-golems/ctk-workbench/worker';
import { buildWorkbench } from '../build/build.ts';
import { gatherLanguages } from '../build/language-projects.ts';
import { display, execute, languageAdapter } from '../src/languages/compiler.ts';
import { languageProject } from '../src/languages/projects.ts';
import { examples } from '../src/examples.ts';

const quiet = () => {};
const projects = gatherLanguages();

for (const { files, spec } of projects) test(spec.id + ' transports every declared result and executes it in isolation', async () => {
  const channel = new MessageChannel();
  try {
    serveAdapter(async () => languageAdapter(), channel.port1 as unknown as Parameters<typeof serveAdapter>[1]);
    const worker = new WorkerClient(channel.port2 as unknown as ConstructorParameters<typeof WorkerClient>[0]);
    await worker.call('init');
    const client = adapterClient(worker);
    const compile = spec.compile;
    const first = await client.compile(files, compile, quiet);
    assert.ok(first.ok, JSON.stringify(first.diagnostics));
    const outputs = first.graph!.stages.filter(s => s.label);
    assert.ok(outputs.length);
    for (const s of outputs) {
      const route = s.name;
      const summary = await client.compile(files, { ...compile, options: { ...compile.options, route } }, quiet);
      assert.ok(summary.ok, JSON.stringify(summary.diagnostics));
      const runs = (name: string) => summary.graph!.stages.find(node => node.name === name)!.runs;
      assert.equal(runs(route), 1);
      const output = await client.output('inspect', quiet);
      assert.ok(output.text.includes('Output ' + route));
      assert.equal(output.experiment!.controls![0].value, route);
      const execution = execute(output.program as Parameters<typeof execute>[0]);
      assert.equal(execution.route, route);
      const result = JSON.parse(display(execution.result));
      switch (spec.id) {
        case 'scheme':
          assert.equal(String(result), '42');
          assert.equal(runs('L3'), route === 'checked' ? 1 : 0);
          break;
        case 'common-lisp':
          assert.deepEqual(result.values.map(String), ['42', ':OK', '21']);
          break;
        case 'elixir':
          assert.deepEqual(route === 'ex' ? result : result.value, ['integer', '42']);
          assert.equal(runs('mid'), route === 'mid' ? 1 : 0);
          break;
        case 'halide':
          if (route !== 'plan') assert.deepEqual(result.pixels, [63,72,81,108,117,126,153,162,171]);
          else assert.ok(result.loops);
          assert.equal(runs('mid'), route === 'mid' ? 1 : 0);
          assert.equal(runs('direct'), route === 'direct' ? 1 : 0);
          break;
        case 'minikanren':
          assert.deepEqual(result.answers, [['red'], ['blue']]);
          assert.equal(result.stopped, 'limit');
          assert.equal(runs('specialized'), route === 'specialized' ? 1 : 0);
      }
    }
    const next = adapterClient(worker);
    const failed = await next.compile({}, compile, quiet);
    assert.equal(failed.ok, false);
    await assert.rejects(client.output('inspect', quiet), /no longer active/);
    await assert.rejects(client.file(compile.sources[0]), /no longer active/);
    await assert.rejects(next.output('inspect', quiet), /Compile the selected project first/);
  } finally { channel.port1.close(); channel.port2.close(); }
});

test('a saved checked Scheme project retains route and source through another store', async () => {
  const kv = memoryKV();
  const open = () => new ProjectStore(examples(projects), kv, languageProject).open('scheme');
  const p = await open();
  const c = p.spec.compile;
  await p.update({ compile: { ...c, options: { ...c.options, route: 'checked' } } });
  await p.write('main.scm', '(+ 10 11)');
  const restored = await open();
  const result = execute({ spec: restored.spec.compile, files: Object.fromEntries(restored.files) });
  assert.equal(result.route, 'checked');
  assert.equal(String(result.result), '21');
});

test('language lab bundles a self-contained browser page and worker', async () => {
  const out = mkdtempSync(join(tmpdir(), 'ctk-languages-'));
  try {
    const built = await buildWorkbench({ languages: true, out, log: quiet });
    const html = readFileSync(built.html, 'utf8');
    assert.ok(html.includes('ctk Languages workbench'));
    assert.ok(built.sizes.worker.packed && built.sizes.examples.packed);
    assert.doesNotMatch(html, /<script[^>]+src=/i);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
