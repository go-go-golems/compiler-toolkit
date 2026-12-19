// Run the archived driver unchanged. The first capture follows the driver's own
// trim, and every observation precedes its post-measurement semantic checks.
import assert from 'node:assert/strict';
import { sample } from './40-pages.mjs';

const [backend,series,scale,policy]=process.argv.slice(2);
assert(['vm','native'].includes(backend));
assert.equal(series,'cohort');
assert(['release','retain'].includes(scale));
assert(['default','small','pressure','reuse','pool','bounded'].includes(policy));
const diagnostic = ['reuse','pressure','pool','bounded'].includes(policy)
  ? await import('./41-pressure.mjs') : null;
const log=console.log;
let base, endpoint, final, complete, peak=0, checkpoints=0;
sample(); // Warm the same reader and its compiler before the worker starts.
console.log=(kind,line,...rest)=>{
  if (kind==='SAMPLE') {
    const row=JSON.parse(line);
    peak=Math.max(peak,row.held);
    if (row.phase==='base') base=row;
    if (row.phase==='after-released') endpoint=row;
    if (row.phase==='closed') final=row;
  } else if(kind==='RESIDENCY') {
    checkpoints++;
    const first=sample();
    const second=sample();
    globalThis.gc();
    if (policy==='bounded') log('MARK','collected');
    const collected=sample();
    const extra=diagnostic?.followup(policy);
    for(const [step,details] of Object.entries({first,second,collected,...extra}))
      log('PAGES',JSON.stringify({backend,scale,policy,step,...details}));
  } else if (kind==='END') complete=JSON.parse(line);
  log(kind,line,...rest);
};
try {
  await import('../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs');
} finally { console.log=log; }
assert.equal(checkpoints,1);
assert.equal(complete.edits,797);
assert.equal(complete.released,754);
assert.equal(complete.packets,scale==='release' ? 3142 : 13162);
assert.equal(peak,scale==='release' ? 43 : 668);
assert.equal(endpoint.held,0);
assert.equal(endpoint.active,43);
assert.equal(endpoint.native.linked-endpoint.native.released,backend==='native' ? 43 : 0);
assert.equal(final.programs,0);
assert.equal(final.native.liveBytes,0);
assert.equal(final.host.windows,base.host.windows);
console.log('MATCHED',JSON.stringify({policy,peak,...complete,
  addedWords:endpoint.heap.usedWords-base.heap.usedWords,
  addedObjects:endpoint.heap.objects-base.heap.objects}));
