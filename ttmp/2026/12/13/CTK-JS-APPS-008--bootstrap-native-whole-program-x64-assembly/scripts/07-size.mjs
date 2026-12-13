// Post-build experiment on the same input. Variants use CTK on Node, never
// replace the native producer's assembly or its linked output.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { compileSource, translate, compileWhole } from '@go-go-golems/ctk-js';
import { simplifyFunction, removeDeadFunctions } from '@go-go-golems/ctk-mid';
import { compileToSo } from '@go-go-golems/ctk-wasm/native';
import { runNative } from '@go-go-golems/ctk-wasm/run/native';
import { classOfInstanceType, fieldOffset } from '../../../../../../apps/js/src/rtq/classes.ts';

const work = join(import.meta.dirname, 'work');
const record = JSON.parse(readFileSync(join(work, 'result.json')));
function measure(label) {
  const so = join(work, label+'.so');
  const stripped = join(work, label+'.stripped.so');
  execFileSync('strip', ['--strip-unneeded', '-o', stripped, so]);
  const run = runNative(join(work,'ctkc-wasi'),stripped,['twice']);
  assert.equal(run.code,0,run.stderr);
  assert.equal(run.stdout,record.node);
  const sections = Object.fromEntries([...execFileSync('size',['-A',so],{encoding:'utf8'}).matchAll(/^(\.text|\.data\.rel\.ro)\s+(\d+)/gm)].map(m=>[m[1],+m[2]]));
  return {bytes:statSync(so).size, stripped:statSync(stripped).size,...sections,output:run.stdout};
}
function histogram(p) {
  const mem = new DataView(new ArrayBuffer(p.image.end));
  for (const d of p.shell.datas.slice(0,2)) new Uint8Array(mem.buffer).set(d.bytes,d.offset[0].value);
  const objects = p.image.objects, sizes = {};
  for (const [i, at] of objects.entries()) {
    const map = mem.getUint32(at,true)-1;
    const type = classOfInstanceType(mem.getInt32(map + fieldOffset('Map','instanceType'),true));
    sizes[type] = (sizes[type] ?? 0) + (objects[i+1] ?? p.image.end) - at;
  }
  return Object.fromEntries(Object.entries(sizes).sort((a,b)=>b[1]-a[1]));
}
const report = {native:measure('program')};
for (const mode of ['control','collector','all']) {
  const p = compileWhole(translate(compileSource(record.input).program).module, {ics:false});
  if (mode==='control') {
    report.builtins = p.pruned;
    report.segments = p.shell.datas.map(d=>d.bytes.length);
    report.image = histogram(p);
  }
  const before = p.ir.fns.map(f=>f.name);
  if (mode!=='control') {
    for (const f of p.ir.fns) if (mode==='all'||f.name==='CollectGarbage') simplifyFunction(f);
    removeDeadFunctions(p.shell,p.ir);
  }
  const after = new Set(p.ir.fns.map(f=>f.name));
  compileToSo({module:p.shell,ir:p.ir},join(work,mode+'.so'),work,{opt:false,importsThrow:false,verify:true});
  report[mode]={...measure(mode),functions:after.size,removed:before.filter(name=>!after.has(name))};
  console.log(mode,report[mode]);
}
writeFileSync(join(work,'size.json'), JSON.stringify(report,null,2)+'\n');
