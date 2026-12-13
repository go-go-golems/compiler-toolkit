// Host control for the complete closed-input compiler. Embed the runtime in the same order as the CLI.
import { files, input, bundle } from './bundle.mjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { compileSource, translate, speculateWhole } from '@go-go-golems/ctk-js';
import { linkArgs } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost, runNative } from '@go-go-golems/ctk-wasm/run/native';

const work = join(import.meta.dirname, 'work');
const entry = `
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
import { compileWhole } from './whole.ts';
import { compileMid } from '@go-go-golems/ctk-backend';
console.log("frontend");
const { program, refused } = compileSource(${JSON.stringify(input)});
const { module, skipped } = translate(program);
if (refused.length || skipped.length) throw new Error('compiler skipped a function');
console.log("whole");
const p = compileWhole(module, { ics: false });
if (p.rejected.size) throw new Error('compiler rejected a function');
console.log("backend");
console.log(compileMid(p.shell, p.ir, { target: 'x64', opt: false, importsThrow: false }).asm);
`;
const source = await bundle(entry);
writeFileSync(join(work, 'assembly.js'), source);
const record = { runtimeFiles: files.length, bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') };
console.log(record);
let phase = 'startup';
const calls = record.calls = { startup: {} };
function hit(name) {
  const counts = calls[phase];
  counts[name] = (counts[name] ?? 0) + 1;
  if (name === 'BigInt' && !record.firstBigInt) {
    record.firstBigInt = { phase, frames: new Error().stack.split('\n').slice(3, 8).map(row => {
      const at = /<anonymous>:(\d+):/.exec(row);
      return { fn: row.trim().split(' (')[0], line: at ? Number(at[1]) - 2 : null };
    }) };
  }
}
const watch = {};
for (const k of ['Proxy','BigInt','Float32Array','Float64Array','BigUint64Array','BigInt64Array','Int32Array','Int16Array','Int8Array','TextEncoder','TextDecoder']) {
  watch[k] = new Proxy(globalThis[k], {
    construct(t, args) { hit(k); return Reflect.construct(t, args); },
    apply(t, r, args) { hit(k); return Reflect.apply(t, r, args); },
  });
}
class View extends DataView {}
for (const key of Object.getOwnPropertyNames(DataView.prototype)) {
  if (/^(set|get)/.test(key)) View.prototype[key] = function(...args) {
    hit('DataView.' + key);
    return DataView.prototype[key].apply(this, args);
  };
}
let asm;
const log = s => {
  if (['frontend', 'whole', 'backend'].includes(s)) {
    phase = s;
    calls[phase] = {};
  } else asm = s;
};
new Function('console', 'process', 'DataView', ...Object.keys(watch), source)({log}, undefined, View, ...Object.values(watch));
console.log(calls);
const path = join(work, 'twice.s'), so = join(work, 'twice.so'), host = buildWasiHost(work);
writeFileSync(path, asm);
execFileSync('cc', linkArgs(path, so, work));
const child = runNative(host, so, ['twice']);
assert.equal(child.code, 0);
assert.equal(child.stdout, execFileSync(process.execPath, ['-e', input], {encoding:'utf8'}));
record.hostOutput = child.stdout;
console.log('linked', record.hostOutput);
const { program, refused } = compileSource(source);
const { module, skipped } = translate(program);
record.functions = program.functions.size;
record.refused = refused.map(r => [r.fn, r.error.message]);
record.skipped = skipped.map(r => [r.fn, r.error.message]);
record.rejections = [...speculateWhole(module, {types:false}).rejected];
console.log(record.functions, record.refused.slice(0, 4), record.skipped.slice(0, 4), record.rejections.slice(0, 4));
writeFileSync(join(import.meta.dirname, '../sources/whole.json'), JSON.stringify(record, null, 2) + '\n');
