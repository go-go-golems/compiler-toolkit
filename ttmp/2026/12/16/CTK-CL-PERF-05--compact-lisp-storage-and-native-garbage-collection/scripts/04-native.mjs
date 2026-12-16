// Standalone population controls and whole Lisp-worker observations.
// 'batch' changes only the constructor. 'scan' changes only the traversal.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Heap, Session, World, native } from '@go-go-golems/ctk-common-lisp';
import { NativeHeap, scanner } from '../../../../../../apps/common-lisp/src/node-heap.ts';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { plan } from '../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/90-observe.mjs';

const [kind,variant,order,revision,label] = process.argv.slice(2);
const timed = !!label;
assert(['heap','vm','native'].includes(kind));
assert(['plain','scan','batch'].includes(variant) && (kind==='heap'||variant!=='batch'));
const H = variant==='scan' ? NativeHeap : Heap;
const source = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex');
const row = {kind, variant, order, revision, label, source, node:process.version, arch:process.arch};
function phase(name, f) {
  if (!timed) return f();
  const start = process.hrtime.bigint();
  const result = f();
  row[name+'_us'] = Number(process.hrtime.bigint() - start) / 1000;
  return result;
}
phase('setup', () => { if (H===NativeHeap) scanner(); });

const width = 256; // Same population as 01-workload.mjs.
function listWindow() {
  const p = mid.program({mems:[{limits:{min:1,max:1}}]});
  const entry = p.declare('list',[],[]);
  p.exportFunction('list',entry);
  p.define(entry,b=>{
    const zero=b['i32.const'](0);
    const lane=i=>({align:3,offset:i*8});
    let tail=b['i64.load'](zero,lane(3*width));
    for (let i=0;i<width;i++) {
      b['i64.store'](zero,b['i64.const'](2n*BigInt(i)),lane(3*i+1));
      b['i64.store'](zero,tail,lane(3*i+2));
      tail=b['i64.load'](zero,lane(3*i));
    }
    b.ret();
  });
  return nativeWindow(p.finish(),[3*width+1]);
}

function exercise() {
  const n=plan.live*width;
  const h=new H({initialWords:3*n,maxWords:3*n});
  const batch=phase('compile',()=> variant==='batch' ? listWindow() : undefined);
  const frame=new BigInt64Array(3*width+1);
  const run=data=>batch.invoke(0,data);
  let head=1n,sum=0n;
  h.roots(()=>[head]);
  try {
    phase('build',()=>{
      for (let j=0;j<plan.live;j++) {
        if (batch) {
          frame[3*width]=head;
          head=h.construct('pair',width,frame,run);
          assert.notEqual(head,undefined);
        } else {
          for (let i=0;i<width;i++) head=h.cons(h.integer(BigInt(i)),head);
        }
      }
    });
    assert.equal(h.describe().objects,n);
    row.count=n;
    row.sweeps=3; // Corresponds to the three GC observations in the first worker.
    phase('scan',()=>{ for (let i=0;i<row.sweeps;i++) h.collect(); });
    assert.equal(h.describe().objects,n);
    phase('read',()=>{
      for (let i=0;i<n;i++) {
        sum+=h.integerValue(h.get(head,0));
        head=h.get(head,1);
      }
    });
    row.sum=Number(sum);
    assert.equal(row.sum,plan.live*width*(width-1)/2);
    assert.equal(head,1n);
    assert.equal(h.collect().objects,0);
  } finally { batch?.close(); }
}

function lisp() {
  const n=plan.files*width;
  const s=phase('bootstrap',()=>new Session(new World(new H())));
  const h=s.world.heap;
  if (kind==='native') s.use(native(nativeWindow));
  try {
    phase('compile',()=>s.evaluate(`
      (defun make-data (n)
        (let ((xs nil)) (dotimes (i n xs) (push i xs))))
      (defun verify-data (xs)
        (let ((total 0) (seen 0))
          (dolist (item xs) (incf total item) (incf seen))
          (values total seen)))`, 'perf05-worker.lisp'));
    const w=s.world, make=w.intern('MAKE-DATA'), verify=w.intern('VERIFY-DATA');
    const baseline=h.collect(), before=s.describe().native.invocations;
    const [data]=phase('build',()=>s.call(make,h.integer(BigInt(n))));
    const keep=w.retain(data);
    row.count=n;
    row.sweeps=plan.files;
    phase('scan',()=>{for(let i=0;i<row.sweeps;i++) h.collect();});
    const live=h.describe();
    assert.ok(live.usedWords>=3*n);
    const answer=phase('read',()=>s.call(verify,keep.get())).map(x=>Number(h.integerValue(x)));
    assert.deepEqual(answer,[n*(n-1)/2,n]);
    row.sum=answer[0];
    row.invocations=s.describe().native.invocations-before;
    assert.equal(row.invocations>0,kind==='native');
    keep.release();
    const released=h.collect();
    assert.equal(live.usedWords-released.usedWords,3*n);
    assert.equal(live.objects-released.objects,n);
    row.extraWords=released.usedWords-baseline.usedWords;
    h.verify();
  } finally { s.close(); }
}
if (kind==='heap') exercise(); else lisp();
row.peakKiB=process.resourceUsage().maxRSS;
console.log(JSON.stringify(row));
