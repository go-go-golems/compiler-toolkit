// Run from the repository root with batch bash .../00-run.sh 01-bootstrap.mjs.
import { buildSync } from 'esbuild';
import { format } from 'node:util';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compileSource, translate, HostRuntime, BUILTIN_OBJECTS, compileWhole } from '@go-go-golems/ctk-js';
import { compileToSo } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';

const work = join(import.meta.dirname, 'work');
const input = 'function twice(x) { return x+x; } console.log(twice(21))';
const entry = `
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
const { program, refused } = compileSource(${JSON.stringify(input)});
const { module, skipped } = translate(program);
if (refused.length || skipped.length) throw new Error('compiler skipped a function');
for (const fn of module.fns) {
  console.log(fn.name, fn.blocks.length);
  for (const v of fn.values()) console.log(v.id, v.kind, v.args.map(a => a.id).join(','), JSON.stringify(v.attrs));
}
`;
const source = buildSync({ stdin: { contents: entry, resolveDir: resolve('apps/js/src') },
  logOverride: { bigint: 'silent' }, write: false, conditions: ['ctk-source'], platform: 'browser', bundle: true, format: 'iife', target: 'es2019' }).outputFiles[0].text;
writeFileSync(join(work, 'compiler.js'), source);
const log = lines => ({log: (...a) => lines.push(format(...a) + '\n')});
const expected = [];
new Function('console', source)(log(expected));
writeFileSync(join(work, 'expected'), expected.join(''));
const { program, refused } = compileSource(source);
const { module, skipped } = translate(program);
const record = { bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex'),
  functions: program.functions.size, refused: refused.map(r => [r.fn, r.error.message]), skipped: skipped.map(r => r.fn) };
console.log(record);
const image = new Map(BUILTIN_OBJECTS.map(o => [o.name, o.props]));
const globals = new Set(image.get('GlobalObject').map(p => p.key));
const missing = new Map();
for (const name of ['Object', 'Function', 'String', 'Number', 'Boolean', 'RegExp', 'Date', 'Array', 'Symbol',
  'Math', 'JSON', 'Map', 'Set', 'Uint16Array', 'Uint8Array', 'Uint32Array', 'DataView', 'BigInt']) {
  const value = globalThis[name];
  const object = image.get('GlobalObject').find(p => p.key === name)?.value.object;
  for (const [host, id, label] of [[value, object, name], [value.prototype, name + 'Prototype', name + '.prototype']]) {
    if (!host) continue;
    const keys = new Set(image.get(id)?.map(p => p.key));
    for (const key of Object.getOwnPropertyNames(host)) {
      const fn = Object.getOwnPropertyDescriptor(host, key).value;
      if (typeof fn === 'function' && key !== 'constructor' && !keys.has(key)) missing.set(fn, label + '.' + key);
    }
  }
}

const used = new Set();
class Probe extends HostRuntime {
  globalGet(k, inside) {
    if (!inside && !globals.has(k)) used.add(k);
    return super.globalGet(k, inside);
  }
  call(c, r, a) {
    if (missing.has(c)) used.add(missing.get(c));
    return super.call(c, r, a);
  }
}
const observed = [];
const probe = new Probe(module, Object.assign(Object.create(globalThis), { console: log(observed) }));
probe.main();
assert.deepEqual(observed, expected);
record.entered = probe.calls.size;
record.outsideImage = [...used];
console.log(record.entered, record.outsideImage);
if (process.argv[2] === 'probe') process.exit(0);
const selected = translate(program, new Set(probe.calls.keys()));
assert.equal(selected.module.fns.length, record.entered);
const p = compileWhole(selected.module, { ics: false });
assert.deepEqual([...p.rejected], []);
const so = join(work, 'compiler.so'), host = buildWasiHost(work);
console.log('link', p.compiled.length);
compileToSo({ module: p.shell, ir: p.ir }, so, work, { opt: false, importsThrow: false });
record.buildPeakKiB = process.resourceUsage().maxRSS;
const rss = join(work, 'compiler.kib');
const actual = execFileSync('/usr/bin/time', ['-f', '%M', '-o', rss, host, so, 'compiler'], { encoding: 'utf8' });
record.nativePeakKiB = Number(readFileSync(rss, 'utf8'));
writeFileSync(join(work, 'actual'), actual);
assert.equal(actual, expected.join(''));
record.match = true;
console.log(record);
writeFileSync(join(import.meta.dirname, '../sources/ign.json'), JSON.stringify(record, null, 2) + '\n');
