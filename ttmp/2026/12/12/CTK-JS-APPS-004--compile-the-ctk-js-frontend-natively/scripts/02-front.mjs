// Run the pinned JS frontend under Node on its own source, without importing
// the CTK backend. Keep the complete bytecode program live through the last GC.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const sha = s => createHash('sha256').update(s).digest('hex');
const file = resolve(process.argv[2], 'work/frontend.js');
const source = readFileSync(file, 'utf8');
const ref = JSON.parse(readFileSync(join(import.meta.dirname, '../sources/native.json'))).inputs[1];
assert.equal(sha(source), ref.source);
function sample(stage) {
  console.log('heap-sample', stage, process.memoryUsage().heapUsed, process.resourceUsage().maxRSS);
}
let frontend;
globalThis.publish = f => { frontend = f; };
await import(pathToFileURL(file));
global.gc();
sample('ready');
const result = frontend(source);
sample('bytecode');
global.gc();
sample('retained');
assert.equal(result.refused.length, 0);
assert.equal(result.program.functions.size, ref.functions);
assert.equal(sha([...result.program.functions.values()].map(f => f.key).join('\n') + '\n'), ref.keys);
console.log('matched', ref.functions);
