// Closed-input native run. The only training data read here are function IDs.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compileSource, translate, compileWhole } from '@go-go-golems/ctk-js';
import { compileToSo } from '@go-go-golems/ctk-wasm/native';
import { tk } from '@go-go-golems/compiler-toolkit';
import { buildWasiHost, runNative } from '@go-go-golems/ctk-wasm/run/native';

const dir = import.meta.dirname, work = join(dir, 'work'), packages = process.argv[2];
mkdirSync(work, { recursive: true });
const read = name => readFileSync(name, 'utf8');
const source = read(join(packages, 'work/typescript.js'));
const ref = JSON.parse(read(join(packages, '../sources/typescript.node.json')));
const calls = JSON.parse(read(join(dir, '../sources/entered.json')));
const sha256 = createHash('sha256').update(source).digest('hex');
assert.equal(sha256, ref.sha256);
assert.equal(sha256, calls.sha256);
const record = { sha256, functions: calls.functions, entered: calls.entered };
function stage(name) {
  console.log(name, Math.round(process.memoryUsage().rss / 1048576), 'MiB RSS');
  writeFileSync(join(work, 'last.json'), JSON.stringify({ ...record, stage: name }, null, 2) + '\n');
}
function lower() {
  stage('frontend');
  const { program, refused } = compileSource(source);
  assert.equal(refused.length, 0);
  assert.equal(program.functions.size, calls.functions);
  stage('translate');
  const { module, skipped } = translate(program, new Set(calls.names));
  assert.equal(skipped.length, 0);
  assert.equal(module.fns.length, calls.entered);
  stage('compileWhole');
  const p = compileWhole(module, { ics: false });
  record.rejected = [...p.rejected];
  record.compiled = p.compiled.length;
  record.omittedClosures = p.withoutIR.length;
  stage('lowered');
  assert.deepEqual(record.rejected, []);
  assert.equal(record.compiled, calls.entered);
  return { ir: p.ir, shell: p.shell };
}
const so = join(work, 'typescript.so');
const host = buildWasiHost(work);
// Consume the module once rather than holding two more whole-module clones.
const watch = { before(e) { if (e.depth === 0 && !e.target?.name) stage(e.name); } };
const p = tk.instrument(watch, lower);
stage('buildNative');
tk.instrument(watch, () => compileToSo({ module: p.shell, ir: p.ir }, so, work, { opt: false, importsThrow: false }));
record.buildPeakKiB = process.resourceUsage().maxRSS;
stage('native');
const run = runNative(host, so, ['typescript']);
record.exit = run.code;
record.signal = run.signal;
record.stdout = Buffer.from(run.stdout, 'latin1').toString();
record.stderr = run.stderr;
stage('compare');
console.log(record);
assert.equal(run.signal, null);
assert.equal(run.code, 0);
assert.equal(record.stdout, ref.stdout);
record.match = true;
writeFileSync(join(dir, '../sources/native.json'), JSON.stringify(record, null, 2) + '\n');
