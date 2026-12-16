// Reconcile records without running a second compiler. Treat logged resource
// sizes as observations. Test only identities, operation counts and lifetimes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { plan } from './90-observe.mjs';

const arches=['x64','arm64'], engines=['vm','native'], series=['single','cohort'];
const wanted = new Set();
for (const arch of arches) for (const backend of engines) for (const family of series)
  for (const checks of [false,true]) wanted.add([arch,backend,family,checks].join('/'));
const range = xs=>[Math.min(...xs),Math.max(...xs)];
const emit = (label,record)=>console.log(label,JSON.stringify(record));
const totals={sessions:0,samples:0,edits:0,packets:0,explicitReleases:0,links:0,invocations:0};
const durations=[];

function reconcile({start,rows,end}) {
  const {arch,backend,series,checks,scale,node,utc} = start;
  assert(wanted.delete([arch,backend,series,checks].join('/')));
  assert.equal(scale,'full');
  assert.deepEqual(start.plan,plan);
  const single=series==='single', native=backend==='native', width=single ? 1 : plan.files;
  const changes=single ? plan.links-1 : 2*plan.population+plan.live;
  const batches=count=>Math.ceil(count/plan.files);
  const fixed=batches(single ? changes : plan.population), growth=single ? 0 : batches(plan.live);
  const epoch=(single ? fixed : 2*fixed)+growth, released=single ? epoch : changes;
  const edits=changes+width;
  assert.equal(start.expected,edits);
  const phases=['base','initial'];
  for (const group of single ? ['single'] : ['before','after']) {
    if (group==='after') {
      phases.push(...Array(growth).fill('growth-held'),...Array(growth).fill('drain'));
    }
    for (let i=0;i<fixed;i++) phases.push(group+'-held',group+'-released');
  }
  phases.push('closed');
  assert.deepEqual(rows.map(p=>p.phase),phases);
  const first=rows[0], initial=rows[1], last=rows[rows.length-1];
  let packets=0;
  for (const row of rows) {
    const live=row.active+row.held, closed=row.phase==='closed';
    // Each installation calls its function once. Every observation rechecks
    // each live closure after recording the counters in that observation.
    assert.equal(row.packets,row.edits+packets);
    packets+=live;
    assert.equal(row.active,closed || row===first ? 0 : width);
    assert.equal(row.programs,closed ? 0 : first.programs+live);
    assert.equal(row.native.linked-row.native.released,native ? live : 0);
    assert.equal(row.host.windows-first.host.windows,native ? live : 0);
    assert.equal(row.host.children,0);
    if (row!==first) assert.equal(row.host.descriptors,initial.host.descriptors);
    assert.deepEqual(row.streams,{openFiles:0,pending:0});
    assert.deepEqual(row.foreign,{openHandles:0,activeCalls:0,retainedCallbacks:0});
    if (row!==first) assert.equal(row.held+row.released,single ? row.epoch : row.edits-width);
    if (row.phase.endsWith('-released')) assert.equal(row.held,0);
  }
  packets+=edits;
  const {utc:finished,...summary}=end;
  assert.deepEqual(summary,{arch,checks,backend,series,scale,edits,packets,released,epoch});
  assert.deepEqual([last.epoch,last.edits,last.packets,last.held,last.released],[epoch,edits,packets,0,released]);
  assert.equal(last.native.invocations>0,native);
  const peak=Math.max(...rows.map(p=>p.held));
  assert.equal(peak,single ? 1 : plan.live);
  const held=rows.find(p=>p.held===peak);
  const group=name=>rows.filter(p=>p.phase===name+'-released');
  const before=group(single ? 'single' : 'before'), after=single ? before : group('after');
  const left=single ? before[0] : before[before.length-1], right=after[after.length-1];
  const fixedRows=single ? before : [...before,...after];
  const pair=selector=>[selector(left),selector(right)];
  const seconds=(Date.parse(finished)-Date.parse(utc))/1000;
  assert(Number.isFinite(seconds));
  const record={
    arch,backend,series,checks,node,utc,end:finished,seconds,
    samples:rows.length,edits,packets,released,epoch,links:last.native.linked,invocations:last.native.invocations,
    owners:[first.programs,left.programs,held.programs,right.programs,last.programs],
    windows:[left.host.windows,held.host.windows,right.host.windows,last.host.windows],
    descriptors:initial.host.descriptors,peakHeld:peak,peakLiveBytes:Math.max(...rows.map(p=>p.native.liveBytes)),
    fixedObjects:range(fixedRows.map(p=>p.heap.objects)),fixedWords:range(fixedRows.map(p=>p.heap.usedWords)),
    growthWords:held.heap.usedWords,capacity:pair(p=>p.heap.capacityWords),
    collections:last.heap.collections,allocations:last.heap.allocations,
    rss:pair(p=>p.host.rss),residentPeakKiB:last.host.peakKiB,heapUsed:pair(p=>p.host.heapUsed),
    heapTotal:pair(p=>p.host.heapTotal),external:pair(p=>p.host.external),arrayBuffers:pair(p=>p.host.arrayBuffers),
    afterRssRange:range(after.map(p=>p.host.rss)),afterHeapRange:range(after.map(p=>p.host.heapUsed)),
  };
  emit('PROFILE',record);
  totals.sessions++;
  totals.samples+=rows.length;
  totals.edits+=edits;
  totals.packets+=packets;
  totals.explicitReleases+=released;
  totals.links+=last.native.linked;
  totals.invocations+=last.native.invocations;
  durations.push(seconds);
}

function *records(name) {
  const file=readFileSync(new URL('../sources/'+name,import.meta.url));
  const raw=name.endsWith('.gz') ? gunzipSync(file) : file;
  for (const line of raw.toString().split('\n')) {
    const row=line.match(/^(?:    \| )?([A-Z]+) (\{.*\})$/);
    if (row) yield [row[1],JSON.parse(row[2])];
  }
}
function *sessions(name) {
  let open;
  for (const [kind,data] of records(name)) {
    if (kind==='START') {
      assert(!open);
      open={start:data,rows:[],measurements:[]};
    } else if (kind==='SAMPLE') open.rows.push(data);
    else if (kind==='RESIDENCY') open.measurements.push(data);
    else if (kind==='END') {
      yield {...open,end:data};
      open=undefined;
    } else assert.notEqual(kind,'FAILURE');
  }
  assert(!open);
}

for (const session of sessions('91-full-raw.txt.gz')) reconcile(session);
assert.deepEqual([...wanted],[]);
emit('TOTAL',{...totals,elapsedSeconds:range(durations)});

// The later positive storage control runs in fresh processes and must not
// inflate the totals of the original fault matrix.
const diagnostic='96-memory-raw.txt.gz';
const coverage={};
for (const [file,labels] of [['95-raw.txt',['DEBUG','PRESSURE','LOAD','SERVICES','SQLITE']],[diagnostic,['STORAGE']]]) {
  const seen=new Set();
  for (const [label,row] of records(file)) if (labels.includes(label)) {
    const variant=row.variant??row.backend;
    const key=[label,row.arch,row.checks,variant].join('/');
    assert(!seen.has(key));
    seen.add(key);
    coverage[label]=(coverage[label]??0)+1;
    if (label==='STORAGE') {
      assert.deepEqual(row.positive,['STORAGE-CONDITION','1']);
      assert.equal(row.following[2],'1');
    }
    if (label==='SERVICES' && row.events) {
      assert.equal(row.events,row.regions);
      assert.equal(row.stops,plan.files);
      assert.equal(row.resumes,row.stops);
      assert.deepEqual(row.missing,[]);
    }
  }
  for (const label of labels) for (const arch of arches) for (const checks of [false,true]) {
    const modes=label==='SERVICES' ? [...engines,'observed','unspecialized'] : engines;
    for (const mode of modes) assert(seen.delete([label,arch,checks,mode].join('/')));
  }
  assert.equal(seen.size,0);
}
emit('FAULTS',coverage);

const memory=new Set();
for (const {start,rows,measurements,end} of sessions(diagnostic)) {
  if (start.scale==='pilot') continue;
  assert.equal(measurements.length,1);
  const [measurement]=measurements;
  const {arch,checks,backend,scale}=start;
  const keep=scale==='retain', key=[arch,checks,backend,scale].join('/');
  assert(!memory.has(key));
  memory.add(key);
  assert.deepEqual(start.plan,plan);
  assert.equal(end.edits,3*plan.files+plan.live);
  assert.equal(end.packets,end.edits+rows.reduce((sum,r)=>sum+r.active+r.held,0));
  const last=rows.find(r=>r.phase==='after-released');
  assert.deepEqual([last.edits,last.held,last.released],[end.edits,0,end.edits-plan.files]);
  assert.deepEqual([measurement.arch,measurement.checks,measurement.backend,measurement.scale,
    measurement.edits,measurement.packets],[arch,checks,backend,scale,end.edits,last.packets]);
  const peak=Math.max(...rows.map(r=>r.held));
  assert.equal(peak,keep ? plan.live : plan.files);
  const closed=rows[rows.length-1];
  assert.deepEqual([closed.phase,closed.programs,closed.host.windows],['closed',0,0]);
  const {initial,control,treated,released}=measurement;
  emit('RESERVE',{arch,checks,backend,scale,edits:end.edits,packets:end.packets,
    samples:rows.length,peak,capacity:last.heap.capacityWords,used:last.heap.usedWords,
    rss:control.rss,noOpDelta:control.rss-initial.rss,returned:control.rss-treated.rss,
    anonymous:control.anonymous-treated.anonymous,physical:control.v8Physical,
    physicalDelta:treated.v8Physical-control.v8Physical,usedV8:control.v8Used,
    arenaFree:control.arenaFree,arenaUsed:control.arenaUsed,released});
}
for (const arch of arches) for (const checks of [false,true])
  for (const backend of engines) for (const scale of ['release','retain'])
    assert(memory.delete([arch,checks,backend,scale].join('/')));
assert.equal(memory.size,0);

const repeats=new Set();
for (const {start,rows,measurements,end} of sessions('96-repeat-raw.txt.gz')) {
  const {arch,checks,backend,scale}=start;
  const key=[backend,checks].join('/');
  assert.equal(arch,'x64');
  assert.equal(scale,'repeat');
  assert(!repeats.has(key));
  repeats.add(key);
  const endpoints=rows.filter(row=>row.phase==='before-released' || row.phase==='after-released');
  const edits=Array.from({length:4},(_,i)=>2*plan.files+i*(plan.live+plan.files));
  assert.deepEqual(endpoints.map(row=>row.edits),edits);
  assert.deepEqual(measurements.map(row=>row.edits),edits);
  assert.equal(rows.filter(row=>row.held===plan.live).length,3);
  assert.equal(end.edits,edits[3]);
  assert.equal(end.packets,end.edits+rows.reduce((sum,row)=>sum+row.active+row.held,0));
  emit('REUSE',{arch,checks,backend,edits,packets:end.packets,
    live:endpoints.map(row=>row.heap.usedWords),capacity:endpoints.map(row=>row.heap.capacityWords),
    programs:endpoints.map(row=>row.programs),windows:endpoints.map(row=>row.host.windows),
    before:measurements.map(row=>row.control.rss),after:measurements.map(row=>row.treated.rss),
    anonymous:measurements.map(row=>row.treated.anonymous),
    physical:measurements.map(row=>row.treated.v8Physical),usedV8:measurements.map(row=>row.treated.v8Used)});
}
for (const backend of engines) for (const checks of [false,true]) assert(repeats.delete([backend,checks].join('/')));
assert.equal(repeats.size,0);
