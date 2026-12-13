import { build } from 'esbuild';
import { resolve, join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compileSource, translate } from '@go-go-golems/ctk-js';
import { runtimeSources } from '../../../../../../apps/js/src/rtq/sources.ts';
import { decimalTables } from '../../../../../../apps/js/src/decimal-tables.ts';

const work = join(import.meta.dirname, 'work');
const input = 'function twice(x) { return x+x; } console.log(twice(21))';
const tables = Object.entries(decimalTables).map(([name, make]) => [name, String.fromCharCode(...make())]);
const entry = `
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
import { compileWhole } from './whole.ts';
import { writeMid } from '@go-go-golems/ctk-mid';
const { program, refused } = compileSource(${JSON.stringify(input)});
const { module, skipped } = translate(program);
if (refused.length || skipped.length) throw new Error('compiler skipped a function');
const p = compileWhole(module, {ics:false});
if (p.rejected.size || !p.compiled.includes('twice') || !p.compiled.includes('main')) throw new Error('expected both functions');
console.log(writeMid(p.shell, p.ir));
`;
const built = await build({ stdin: { contents: entry, resolveDir: resolve('apps/js/src') },
  logOverride: { bigint: 'silent' }, write: false, conditions: ['ctk-source'], platform: 'browser', bundle: true,
  format: 'iife', target: 'es2019', plugins: [{name: 'resources', setup(b) {
    b.onLoad({filter: /\/rtq\/sources\.ts$/}, () => ({
      contents: 'export function runtimeSources(){return ' + JSON.stringify(runtimeSources()) + '}'
    }));
    b.onLoad({filter: /\/decimal-tables\.ts$/}, () => ({
      contents: `export const decimalTables = {};
        for (const [name, s] of ${JSON.stringify(tables)}) {
          decimalTables[name] = () => {
            const a = new Uint8Array(s.length);
            for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
            return a;
          };
        }`
    }));
  }}] });
const source = built.outputFiles[0].text;
writeFileSync(join(work,'compiler.js'), source);
// Coverage alone crosses the process boundary. No training Mid is saved.
const session = new Session();
session.connect();
await session.post('Profiler.enable');
await session.post('Profiler.startPreciseCoverage',{callCount:true,detailed:false});
let bytes = 0;
runInNewContext(source, { console:{log(s){ bytes += Buffer.byteLength(s); }} }, {filename:'compiler.js'});
const {result} = await session.post('Profiler.takePreciseCoverage');
session.disconnect();
const ranges = result.find(r => r.url === 'compiler.js').functions.map(f=>f.ranges[0]).filter(r=>r.count);
const {program, refused} = compileSource(source);
const ids = [...program.functions].map(([key, f]) => ({ key, id: f.id, start: Number(key.split('@')[1]) }));
console.log({bytes,ranges:ranges.length,ids:ids.length,refused:refused.length});
// Keep synthetic class bodies. For a method V8 starts at its name, while
// CTK uses the parameter list. Find the first function inside each range.
const bodies = new Set(ids.filter(f=>!/^src@\d+$/.test(f.key)).map(f=>f.id));
const sorted = ids.filter(f=>/^src@\d+$/.test(f.key)).sort((a,b)=>a.start-b.start);
for(const r of ranges) {
  if(r.startOffset===0 && r.endOffset===source.length) continue;
  const f = sorted.find(f => f.start>=r.startOffset && f.start<r.endOffset);
  if(f) bodies.add(f.id);
  else throw new Error('unmatched range ' + JSON.stringify(r));
}
const {module, skipped} = translate(program,bodies);
assert.deepEqual(skipped,[]);
assert.equal(module.fns.length,bodies.size);
const record = {input, sha256:createHash('sha256').update(source).digest('hex'),bytes:Buffer.byteLength(source),
  functions:ids.length, refused:refused.map(r=>[r.fn,r.error.message]), selected:bodies.size};
console.log(record);
writeFileSync(join(work,'training.json'),JSON.stringify({record,bodies:[...bodies]}));
