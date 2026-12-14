import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModulePackage, Program } from '@go-go-golems/ctk-js/browser';
import { adapterClient, serveAdapter, WorkerClient } from '@go-go-golems/ctk-workbench/worker';
import { memoryKV, ProjectStore } from '@go-go-golems/ctk-workbench';
import { execute, jsAdapter } from '../src/js/compiler.ts';
import { gatherJS } from '../build/js-projects.ts';
import { examples as builtins } from '../src/examples.ts';
import { blankJSProject } from '../src/js/projects.ts';

const examples = builtins(gatherJS());

test('a cloned JS output runs independently and leaves Ign provenance in the compiler', async () => {
  const channel = new MessageChannel();
  try {
    serveAdapter(async () => jsAdapter(), channel.port1 as unknown as Parameters<typeof serveAdapter>[1]);
    const worker = new WorkerClient(channel.port2 as unknown as ConstructorParameters<typeof WorkerClient>[0]);
    await worker.call('init');
    const adapter = adapterClient(worker);
    const project = examples[0];
    const sum = await adapter.compile(await project.files(), project.spec.compile, () => {});
    assert.ok(sum.ok, JSON.stringify(sum.diagnostics));
    for (const stage of ['generate', 'verify', 'translate']) assert.ok(sum.trace.stages.some(s => s.name === stage));
    const ir = sum.trace.functions.twice[0].ir!;
    const line = ir.lines.find(l => l.ref && l.loc)!;
    assert.match(line.loc!, /^main\.js:2:/);
    const output = await adapter.output('bytecode', () => {});
    const program = output.program as Program;
    assert.equal(execute(program), 42);
    program.functions.clear();
    assert.equal(execute((await adapter.output('bytecode', () => {})).program as Program), 42);
    assert.equal((await adapter.lineage(ir.ir, 'twice', line.ref!)).ref, line.ref);
    assert.ok(Object.values(output.notes!).some(n => n.help.startsWith('Add(') && n.loc?.startsWith('main.js:2:')));
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
});

test('a module session links both files, and offsets from math.js point into math.js', async () => {
  const adapter = jsAdapter();
  const project = examples.find(p => p.spec.id === 'modules')!;
  const sum = await adapter.compile(await project.files(), project.spec.compile, () => {});
  assert.ok(sum.ok, JSON.stringify(sum.diagnostics));
  const ir = sum.trace.functions['math.js:add'][0].ir!;
  assert.ok(ir.lines.some(l => l.loc?.startsWith('math.js:2:')));
  const result = await adapter.output('bytecode', () => {});
  const exports = execute(structuredClone(result.program) as ModulePackage) as { total: number };
  assert.equal(exports.total, 42);
});

test('refused functions and syntax errors name the entry and line, a failed compile clears the artifact', async () => {
  const adapter = jsAdapter();
  const spec = blankJSProject('scratch').compile;
  const compile = (source: string) => adapter.compile({ 'main.js': source }, spec, () => {});
  const sum = await compile('function never() { return 1; }\nfunction gen() { return 1n; }\nreturn 42');
  assert.ok(sum.ok);
  assert.match(sum.diagnostics[0].message, /Refused gen/);
  assert.equal(sum.diagnostics[0].line, 2);
  assert.equal(sum.diagnostics[0].file, 'main.js');
  spec.options.mode = 'script';
  const bad = await compile('const x = 1;\nreturn x;');
  assert.equal(bad.ok, false);
  assert.equal(bad.diagnostics[0].line, 2);
  assert.equal(bad.diagnostics[0].col, 1);
  await assert.rejects(adapter.output('bytecode', () => {}), /Compile/);
});

test('new JS projects and saved edits use frontend defaults without C compiler flags', async () => {
  const kv = memoryKV();
  const projects = new ProjectStore(examples, kv, blankJSProject);
  await projects.create('scratch');
  const scratch = await projects.open('scratch');
  await scratch.write('main.js', 'return 42');
  const restored = await new ProjectStore(examples, kv, blankJSProject).open('scratch');
  assert.equal(restored.read('main.js'), 'return 42');
  assert.equal(restored.spec.compile.target, 'bytecode');
  assert.equal(restored.spec.run.kind, 'ign');
  assert.equal(restored.spec.compile.include, undefined);
});
