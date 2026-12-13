// Run from the repository root with batch bash .../00-run.sh 01-bootstrap.mjs ign|tjs|mid|asm.
// Ign and whole-program TJS include main. Integer Mid and assembly export twice alone.
import { input, bundle } from './bundle.mjs';
import { readMid } from '@go-go-golems/ctk-mid';
import { format } from 'node:util';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compileSource, translate, HostRuntime, BUILTIN_OBJECTS, compileWhole } from '@go-go-golems/ctk-js';
import { buildHost, compileToSo, linkArgs } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';

const work = join(import.meta.dirname, 'work');
const stage = process.argv[2] ?? 'ign';
assert.ok(['ign', 'tjs', 'mid', 'asm'].includes(stage));
const dump = `for (const fn of functions) {
  console.log(fn.name, fn.blocks.length);
  for (const v of fn.values()) console.log(v.id, v.kind, v.args.map(a => a.id).join(','), JSON.stringify(v.attrs));
}
`;
const ign = 'const functions = module.fns;\n' + dump;
const tjs = `
import { speculateWhole } from './whole.ts';
const p = speculateWhole(module, { ics: false });
if (p.rejected.size) throw new Error('compiler rejected a function');
const functions = p.tjs.fns;
` + dump;
const integer = `
import { lowerIntegers } from './lower.ts';
const p = lowerIntegers(module);
if (!p.names.includes('twice')) throw new Error('missing integer function');
`;
const mid = integer + `
import { writeMid } from '@go-go-golems/ctk-mid';
console.log(writeMid(p.shell, p.ir));
`;
const asm = integer + `
import { compileMid } from '@go-go-golems/ctk-backend';
console.log(compileMid(p.shell, p.ir, { target: 'x64', opt: false, importsThrow: false }).asm);
`;
const entry = `
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
const { program, refused } = compileSource(${JSON.stringify(input)});
const { module, skipped } = translate(program);
if (refused.length || skipped.length) throw new Error('compiler skipped a function');
`;
const source = await bundle(entry + { ign, tjs, mid, asm }[stage]);
writeFileSync(join(work, 'compiler.js'), source);
const log = lines => ({log: (...a) => lines.push(format(...a) + '\n')});
const expected = [];
new Function('console', 'process', source)(log(expected), undefined);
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
// Mirror the native image for optional host features in diagnostics and the stopwatch.
const probe = new Probe(module, Object.create(globalThis, {
  console: { value: log(observed) }, performance: { value: undefined }, process: { value: undefined },
}));
probe.main();
if (stage === 'ign' || stage === 'tjs') assert.deepEqual(observed, expected);
else assert.ok(observed.join('').trim().length > 0);
record.entered = probe.calls.size;
record.outsideImage = [...used];
console.log(record.entered, record.outsideImage);
assert.deepEqual(record.outsideImage, []);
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
if (stage === 'ign' || stage === 'tjs') {
  assert.equal(actual, expected.join(''));
  record.projection = actual.trimEnd().split('\n');
}
else {
  const target = join(work, 'integer.so');
  if (stage === 'mid') {
    const program = readMid(actual);
    record.midOps = program.ir.fn('twice').values().map(v => v.kind);
    compileToSo(program, target, work, { opt: false, importsThrow: false });
  } else {
    const path = join(work, 'integer.s');
    writeFileSync(path, actual);
    execFileSync('cc', linkArgs(path, target, work));
    record.assemblyBytes = Buffer.byteLength(actual);
  }
  const name = Buffer.from('twice').toString('hex');
  const answer = execFileSync(buildHost(work), [], { encoding: 'utf8',
    input: `instantiate 0 ${target}\ninvoke 0 ${name} ${(21).toString(16)}\n` });
  const reference = execFileSync(process.execPath, ['-e', input], {encoding:'utf8'});
  assert.equal(answer, `ok\nok ${Number(reference).toString(16)}\n`);
  record.twice21 = Number(reference);
}
record.match = true;
console.log(record);
writeFileSync(join(import.meta.dirname, '../sources/' + stage + '.json'), JSON.stringify(record, null, 2) + '\n');
