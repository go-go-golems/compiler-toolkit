// Compile the unmodified APPS-002 frontend and call its public entry point
// twice inside the executable. Only source texts go into the driver.
import { compileSource, translate, compileWhole, buildNative } from '@go-go-golems/ctk-js';
import { buildWasiHost, runNative } from '@go-go-golems/ctk-wasm/run/native';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const read = path => readFileSync(path, 'utf8');
const sha = text => createHash('sha256').update(text).digest('hex');
const [packages, previous] = process.argv.slice(2);
const work = join(import.meta.dirname, 'work');
mkdirSync(work, { recursive: true });
const bundle = read(join(previous, 'work/frontend.js'));
const mustache = read(join(packages, 'work/mustache.js'));
assert.equal(sha(bundle), JSON.parse(read(join(previous, '../sources/self.json'))).sha256);
assert.equal(sha(mustache), JSON.parse(read(join(packages, '../sources/mustache.node.json'))).sha256);
const inputs = [mustache, bundle];
const source = `
function publish(compile) {
  for (const input of ${JSON.stringify(inputs)}) {
    const result = compile(input);
    console.log("refused", result.refused.length);
    for (const f of result.program.functions.values()) console.log(f.key);
  }
}
${bundle}
`;
// RSS includes non-heap memory. Emit point samples alongside V8's GC trace.
function sample(stage) {
  console.log('heap-sample', stage, process.memoryUsage().heapUsed, process.resourceUsage().maxRSS);
}
sample('ready');
const { program, refused } = compileSource(source);
sample('bytecode');
assert.equal(refused.length, 0);
const { module, skipped } = translate(program);
assert.equal(skipped.length, 0);
sample('translation');
const record = { driverFunctions: module.fns.length, inputs: [] };
console.log('compileWhole', record);
const p = compileWhole(module);
assert.deepEqual([...p.rejected], []);
sample('whole');
console.log('buildNative', p.compiled.length);
const so = join(work, 'frontend.so');
const host = buildWasiHost(work);
buildNative(p, so, { dir: work });
sample('native');
console.log('native');
const run = runNative(host, so, ['frontend']);
const out = Buffer.from(run.stdout, 'latin1').toString();
writeFileSync(join(work, 'native.txt'), out);
console.log('exit', run.code, run.signal, run.stderr, out.slice(0, 180), out.slice(-180));
assert.equal(run.signal, null);
assert.equal(run.code, 0);
let expected = '';
for (const input of inputs) {
  const result = compileSource(input);
  assert.equal(result.refused.length, 0);
  const keys = [...result.program.functions.values()].map(f => f.key).join('\n') + '\n';
  record.inputs.push({ source: sha(input), functions: result.program.functions.size, keys: sha(keys) });
  expected += 'refused 0\n' + keys;
}
writeFileSync(join(work, 'expected.txt'), expected);
assert.equal(sha(out), sha(expected));
record.orderedKeysMatch = true;
console.log(record);
writeFileSync(join(import.meta.dirname, '../sources/native.json'), JSON.stringify(record, null, 2) + '\n');
