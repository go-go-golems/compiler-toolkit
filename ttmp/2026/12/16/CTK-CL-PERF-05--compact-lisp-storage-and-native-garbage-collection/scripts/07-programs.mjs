// Run CL-016's training and held-out functions with each heap in a fresh process.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Heap, World, Session, native } from '@go-go-golems/ctk-common-lisp';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Heap as Control } from './06-control.ts';

const [engine,variant,order,revision,label] = process.argv.slice(2);
const src = new URL('../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp',import.meta.url);
const program = readFileSync(src,'utf8');
const sha = data => createHash('sha256').update(data).digest('hex');
const row = {engine,variant,order,revision,label,arch:process.arch,node:process.version,
  program:sha(program),worker:sha(readFileSync(new URL(import.meta.url)))};
assert(['vm','native'].includes(engine));
const H = {control:Control,candidate:Heap,scan:NativeHeap}[variant];
const h = new H();
function phase(name, f) {
  const before=h.describe();
  const time = label && process.hrtime.bigint();
  const answer=f();
  const us = label && Number(process.hrtime.bigint()-time)/1000;
  const after=h.describe();
  row[name]={us,allocations:after.allocations-before.allocations,collections:after.collections-before.collections};
  return answer;
}

// Same source, independent integer checks and input sizes as CL-016.
const names = 'numeric counter visitor parser wide escaped bytes defaults'.split(' ');
function expected(name,n) {
  let sum = 0;
  for(let i=0;i<n;i++) sum+=({
    numeric:i*i+(n-i)**2,counter:3*(i+1)+1,visitor:i+16,parser:i%2?46:51,
    wide:i,escaped:i%2?i:0,bytes:255-i,defaults:i%2?4*i+3:3*i+1,
  })[name];
  return sum;
}

const s=phase('setup',()=>new Session(new World(h)));
try {
  if (engine==='native') s.use(native(nativeWindow));
  const file=phase('compile',()=>s.compile(program,'40-program.lisp'));
  phase('load',()=>s.load(file));
  const workloads=names.map(name=>[name,s.world.intern(name.toUpperCase()+'-BATCH')]);
  const call=(fn,n)=>s.call(fn,h.integer(BigInt(n))).map(x=>Number(h.integerValue(x)));
  // CL-016's hexadecimal width warms bindings. All byte values are measured.
  phase('warm',()=>{for(const [name,fn] of workloads) assert.deepEqual(call(fn,16),[expected(name,16)]);});
  h.collect();
  const before=s.describe().native.invocations;
  for(const [name,fn] of workloads) {
    const result=phase(name,()=>call(fn,256));
    assert.deepEqual(result,[expected(name,256)]);
    row[name].sum=result[0];
  }
  row.invocations=s.describe().native.invocations-before;
  assert.equal(row.invocations>0,engine==='native');
  row.live=h.collect();
  h.verify();
} finally { s.close(); }
const state=s.describe().native;
assert.equal(state.linked,state.released);
assert.equal(state.liveBytes,0);
row.peakKiB=process.resourceUsage().maxRSS;
console.log(JSON.stringify(row));
