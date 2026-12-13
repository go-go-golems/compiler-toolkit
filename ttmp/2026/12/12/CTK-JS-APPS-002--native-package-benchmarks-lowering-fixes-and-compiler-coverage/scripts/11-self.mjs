// Bundle the actual JS emitted by CTK-hosted TypeScript. Run the frontend
// inside CTK, feed it its own bundle, then run that program to compile Mustache.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildSync } from 'esbuild';
import { compileSource, translate, HostRuntime } from '@go-go-golems/ctk-js';

const input = resolve(process.argv[2]);
const dir = import.meta.dirname, work = join(dir, 'work'), root = join(work, 'emitted');
const sha = x => createHash('sha256').update(x).digest('hex');
const read = name => readFileSync(name, 'utf8');
const sources = JSON.parse(read(join(dir, '../sources/emission.json')));
for (const { file, sha256 } of sources.outputs) assert.equal(sha(read(join(root, file))), sha256, file);
const r = buildSync({
  stdin: { contents: "import {compileSource} from './front/generate.ts'; publish(compileSource);", resolveDir: root },
  // The input path suffixes preserve relative imports. All local modules must already be JavaScript.
  absWorkingDir: root, loader: { '.ts': 'js' }, target: 'es2019', format: 'iife', platform: 'browser',
  bundle: true, write: false, metafile: true, logLevel: 'silent',
});
const files = Object.keys(r.metafile.inputs);
for (const file of files.filter(f => f.endsWith('.ts'))) assert(sources.outputs.some(x => x.file === file), file);
const bundle = r.outputFiles[0].text;
writeFileSync(join(work, 'frontend.js'), bundle);
console.log('frontend', bundle.length, files.length, 'inputs');
const report = { bytes: Buffer.byteLength(bundle), sha256: sha(bundle), inputs: files, stages: [] };

function run(compiled, globals, name) {
  const { program, refused } = compiled;
  if (refused.length) throw refused[0].error;
  const { module, skipped } = translate(program);
  if (skipped.length) throw skipped[0].error;
  const counts = { name, functions: program.functions.size, translated: module.fns.length,
    resumable: module.fns.filter(f => f.meta.resumeKind).length };
  console.log(counts);
  report.stages.push(counts);
  new HostRuntime(module, Object.assign(Object.create(globalThis), globals)).main();
}

function frontend(compiled, name) {
  let compile;
  run(compiled, { publish(fn) { compile = fn; } }, name);
  assert.equal(typeof compile, 'function');
  return compile;
}
const first = compileSource(bundle);
const inside = frontend(first, 'compiler built by Node-hosted CTK');
const second = inside(bundle);
const rebuilt = frontend(second, 'compiler built by CTK-hosted CTK');
const keys = c => [...c.program.functions.values()].map(f => f.key);
report.sameFunctionKeys = JSON.stringify(keys(first)) === JSON.stringify(keys(second));
const oracle = JSON.parse(read(join(input, '../sources/mustache.node.json')));
const application = read(join(input, 'work/mustache.js'));
assert.equal(sha(application), oracle.sha256);
let stdout = '';
run(rebuilt(application), { console: { log(...values) { stdout += values.join(' ') + '\n'; } } }, 'Mustache built by rebuilt frontend');
assert.equal(stdout, oracle.stdout);
report.output = stdout;
console.log('Mustache matches Node', report.sameFunctionKeys);
writeFileSync(join(dir, '../sources/self.json'), JSON.stringify(report, null, 2) + '\n');
