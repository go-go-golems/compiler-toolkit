// Non-timed diagnostic only. Observe each successful birth and every slide
// without retaining a single object as a Lisp root. No changes to production.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Heap, World, Session, native } from '@go-go-golems/ctk-common-lisp';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const program = readFileSync(new URL('../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp',import.meta.url),'utf8');
// Closed forms of the CL-016 checksums at width 256.
const n=256, sum=n*(n-1)/2;
const expected={numeric:n*(2*n*n+1)/3,counter:3*(sum+n)+n,visitor:sum+16*n,parser:(51+46)*n/2,
  wide:sum,escaped:(n/2)**2,bytes:sum,defaults:7*(n/2)*(n/2-1)+8*n/2};

function track(h) {
  const objects=new Map();
  const byKind=new Map();
  function row(kind) {
    if (!byKind.has(kind)) byKind.set(kind,{objects:0,allocated:0,moved:0,freed:0,live:0});
    return byKind.get(kind);
  }
  // These are the TypeScript heap's internal methods, observed in a ticket
  // script as in the earlier CL-016 GC probe. Always compare public totals.
  const make=h.make.bind(h), compact=h.compact.bind(h);
  h.make=(kind,fields)=>{
    const word=make(kind,fields), words=1+fields.length;
    assert(!objects.has(word));
    objects.set(word,{kind,words});
    row(kind).objects++;
    row(kind).allocated+=words;
    return word;
  };
  h.compact=args=>{
    const before=h.describe();
    assert.equal(objects.size,before.objects);
    compact(args);
    // Physical allocation order is insertion order. Every survivor after
    // the first dead record must move, including a record overlapping itself.
    let moved=0,freed=0;
    for(const [w,{kind,words}] of objects) {
      if (!h.alive(w)) {
        objects.delete(w);
        row(kind).freed+=words;
        freed+=words;
      } else if(freed) {
        row(kind).moved+=words;
        moved+=words;
      }
    }
    const after=h.describe();
    assert.equal(objects.size,after.objects);
    assert.equal(moved,after.movedWords-before.movedWords);
    assert.equal(freed,after.reclaimedWords-before.reclaimedWords);
  };
  let previous=h.describe();
  return name=>{
    const now=h.describe();
    for(const {kind,words} of objects.values()) row(kind).live+=words;
    const total=key=>[...byKind.values()].reduce((n,v)=>n+v[key],0);
    assert.equal(total('live'),now.usedWords);
    assert.equal(total('objects'),now.allocations-previous.allocations);
    assert.equal(total('allocated')-total('freed'),now.usedWords-previous.usedWords);
    assert.equal(total('moved'),now.movedWords-previous.movedWords);
    const result={name,byKind:Object.fromEntries(byKind),objects:total('objects'),allocated:total('allocated'),
      freed:total('freed'),moved:total('moved'),live:total('live'),collections:now.collections-previous.collections};
    previous=now;
    byKind.clear();
    return result;
  };
}

for (const H of [Heap,NativeHeap]) for (const engine of ['vm','native']) {
  const h=new H(), report=track(h), s=new Session(new World(h));
  try {
    if(engine==='native') s.use(native(nativeWindow));
    s.load(s.compile(program,'40-program.lisp'));
    const calls=Object.keys(expected).map(name=>[name,s.world.intern(name.toUpperCase()+'-BATCH')]);
    for(const [,fn] of calls) s.call(fn,h.integer(16n));
    h.collect();
    const phases=[report('loaded')];
    const before=s.describe().native.invocations;
    for(const [name,fn] of calls) {
      const result=s.call(fn,h.integer(BigInt(n)));
      assert.deepEqual(result.map(x=>Number(h.integerValue(x))),[expected[name]]);
      phases.push(report(name));
    }
    assert.equal(s.describe().native.invocations>before,engine==='native');
    h.collect();
    phases.push(report('endpoint'));
    h.verify();
    for(const phase of phases) console.log('CENSUS',JSON.stringify({engine,heap:H.name,arch:process.arch,...phase}));
  } finally { s.close(); }
}
