// One Linux process, one live world, and no execution-history arrays.
// The only intentionally retained Lisp roots are the explicit held entries.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Session, native, CompiledFile } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { measure, plan, source } from './90-observe.mjs';

const [backend,series,scale] = process.argv.slice(2);
assert(['vm','native'].includes(backend));
assert(['single','cohort'].includes(series));
const repeat=scale==='repeat';
const diagnostic = repeat || scale==='release' || scale==='retain';
assert(diagnostic ? series==='cohort' : ['pilot','full'].includes(scale));
const linked = backend === 'native', single = series === 'single', pilot = scale === 'pilot';
const width = single ? 1 : plan.files;
const stable = pilot || diagnostic ? plan.files : plan.population;
const growing = pilot ? plan.files : plan.live;
const peaks = repeat ? 3 : 1; // first exposure followed by two reuse intervals
const expected = single ? (pilot ? plan.files+1 : plan.links) : width+stable+peaks*(growing+stable);
const utc = () => new Date().toISOString();
const emit = (type,data) => console.log(type,JSON.stringify(data));
emit('START',{utc:utc(),arch:process.arch,node:process.version,checks:tk.checks(),backend,series,scale,plan,expected});

const s = new Session(), w = s.world, h = w.heap;
if (linked) s.use(native(nativeWindow));
const allocation = diagnostic ? (await import('./96-memory.mjs')).allocationProbe(s) : undefined;
const slots = Array.from({length:width},(_,i)=>{
  const name = 'EDIT-'+i;
  return {name,symbol:w.intern(name),file:'/cohort/'+name+'.lisp'};
});
const held = [];
let edits = 0, packets = 0, released = 0, epoch = 0, baseline, warm;
let last = 'boot';
const one = h.integer(1n);
function call(entry,fn) {
  const n = linked ? s.describe().native.invocations : 0;
  const words = s.call(fn,one);
  assert.deepEqual(words.map(word=>Number(h.integerValue(word))),[++entry.value,entry.stamp]);
  if (linked) assert(s.describe().native.invocations>n);
  packets++;
}
function replace(slot) {
  const stamp = ++edits;
  const text = source(slot.name,stamp);
  if (single) s.evaluate(text,slot.file);
  else {
    const compiled = s.compile(text,slot.file).encode();
    s.load(CompiledFile.decode(compiled));
  }
  const fn = w.symbol(slot.symbol).function.get();
  slot.entry = {fn,pool:h.get(fn,1),stamp,value:stamp};
  call(slot.entry,slot.symbol);
}
function keep(entry) {
  held.push({entry,root:w.retain(entry.fn)});
}
function retire(n) {
  const discarded = [];
  while (discarded.length<n) {
    const {entry,root} = held.pop();
    root.release();
    discarded.push(entry);
    released++;
  }
  return discarded;
}

async function point(phase,discarded=[]) {
  last = phase;
  const state = await measure(s);
  const {programs,native,foreign,streams,host} = state;
  const closed = phase==='closed';
  const active = edits && !closed ? width : 0;
  const owned = active+held.length;
  baseline ??= state;
  if (phase==='initial') warm=state;
  emit('SAMPLE',{phase,epoch,edits,packets,active,held:held.length,released,...state});
  assert.equal(programs,closed ? 0 : baseline.programs+owned);
  assert.equal(native.linked-native.released,linked ? owned : 0);
  assert.equal(native.liveBytes>0,linked && owned>0);
  assert.equal(native.invocations>0,linked && edits>0);
  assert.equal(host.windows,baseline.host.windows+(linked ? owned : 0));
  assert.equal(host.children,0);
  if (warm) assert.equal(host.descriptors,warm.host.descriptors);
  assert.deepEqual(streams,{openFiles:0,pending:0});
  assert.deepEqual(foreign,{openHandles:0,activeCalls:0,retainedCallbacks:0});
  if (allocation && (phase==='after-released' || (repeat && phase==='before-released'))) {
    // Every active definition still has to survive a call below.
    emit('RESIDENCY',{arch:process.arch,checks:tk.checks(),backend,scale,phase,edits,packets,...allocation()});
    h.verify();
    assert.equal(s.describe().programs,programs);
  }
  for (const {fn,pool,stamp} of discarded) {
    assert(!h.alive(fn),'obsolete closure '+stamp);
    assert(!h.alive(pool),'obsolete pool '+stamp);
  }
  if (!active) return;
  for (const {entry,symbol} of slots) {
    assert.equal(w.symbol(symbol).function.get(),entry.fn);
    assert(h.alive(entry.fn) && h.alive(entry.pool));
    call(entry,symbol);
  }
  for (const {entry,root} of held) {
    assert.equal(root.get(),entry.fn);
    assert(h.alive(entry.fn) && h.alive(entry.pool));
    call(entry,root.get());
  }
}

// Rotation visits every file before a second edit of that file. Preserve
// the final partial group to reach the exact size of the reference cohort.
async function phase(name,count,grow=false) {
  while (count) {
    epoch++;
    const size = Math.min(plan.files,count);
    const discarded = [];
    for (let i=0;i<size;i++) {
      const slot = slots[(plan.seed+epoch+i)%width];
      if (!single || !i) keep(slot.entry);
      else discarded.push(slot.entry);
      replace(slot);
    }
    count -= size;
    await point(name+'-held',discarded);
    if (!grow) await point(name+'-released',retire(held.length));
  }
}
try {
  await point('base');
  for (const slot of slots) replace(slot);
  await point('initial');
  if (single) await phase('single',expected-1);
  else {
    await phase('before',stable);
    const accumulate=scale!=='release';
    for (let peak=0;peak<peaks;peak++) {
      await phase('growth',growing,accumulate);
      assert.equal(held.length,accumulate ? growing : 0);
      while (held.length) await point('drain',retire(Math.min(plan.files,held.length)));
      await phase('after',stable);
    }
  }
  assert.equal(edits,expected);
  assert.equal(held.length,0);
} catch (error) {
  emit('FAILURE',{utc:utc(),last,epoch,edits,packets,held:held.length});
  throw error;
} finally {
  retire(held.length);
  s.close();
}
await point('closed');
emit('END',{utc:utc(),arch:process.arch,checks:tk.checks(),backend,series,scale,edits,packets,released,epoch});
