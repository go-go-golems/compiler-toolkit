// Reconcile records without running a second compiler. Treat logged resource
// sizes as observations. Test only identities, operation counts and lifetimes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { plan } from './90-observe.mjs';

const records = gunzipSync(readFileSync(new URL('../sources/91-full-raw.txt.gz',import.meta.url)));
const arches=['x64','arm64'], engines=['vm','native'], series=['single','cohort'];
const wanted = new Set();
for (const arch of arches) for (const backend of engines) for (const family of series)
  for (const checks of [false,true]) wanted.add([arch,backend,family,checks].join('/'));
const range = xs=>[Math.min(...xs),Math.max(...xs)];
const emit = (label,record)=>console.log(label,JSON.stringify(record));
const totals={sessions:0,samples:0,edits:0,packets:0,explicitReleases:0,links:0,invocations:0};
const durations=[];

function reconcile({start,rows},end) {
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
  assert.deepEqual(end,{utc:end.utc,arch,checks,backend,series,scale,edits,packets,released,epoch});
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
  const seconds=(Date.parse(end.utc)-Date.parse(utc))/1000;
  const record={
    arch,backend,series,checks,node,utc,end:end.utc,seconds,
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

let open;
for (const line of records.toString().split('\n')) {
  const match=line.match(/^    \| (START|SAMPLE|END|FAILURE) (\{.*\})$/);
  if (!match) continue;
  const [,kind,json]=match, data=JSON.parse(json);
  if (kind==='START') {
    assert(!open);
    open={start:data,rows:[]};
  } else if (kind==='SAMPLE') open.rows.push(data);
  else {
    assert.equal(kind,'END');
    reconcile(open,data);
    open=undefined;
  }
}
assert(!open);
assert.deepEqual([...wanted],[]);
emit('TOTAL',{...totals,elapsedSeconds:range(durations)});
