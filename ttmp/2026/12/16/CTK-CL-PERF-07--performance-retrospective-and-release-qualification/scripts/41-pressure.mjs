// End-stage JS allocation and synchronous GC controls. Run only in disposable
// workers, before calling the active Lisp definitions again.
import assert from 'node:assert/strict';
import { sample } from './40-pages.mjs';

export function followup(policy) {
  const observations={};
  if (policy==='reuse') {
    // Same 32 MiB double payload as the JS-only calibration.
    const arrays=Array.from({length:4096},()=>new Array(1024).fill(1.5));
    globalThis.gc();
    observations.grown=sample();
    assert.equal(arrays.reduce((sum,a)=>sum+a[0]+a[1023],0),3*arrays.length);
    arrays.length=0;
    globalThis.gc();
    observations.dropped=sample();
  }
  globalThis.gc();
  if (policy==='pool') console.log('MARK','ordinary');
  observations.ordinary=sample();
  globalThis.gc({type:'major',execution:'sync',flavor:'last-resort'});
  if (policy==='pool') console.log('MARK','pressure');
  observations.pressure=sample();
  return observations;
}
