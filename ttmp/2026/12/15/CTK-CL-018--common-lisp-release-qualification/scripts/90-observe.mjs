// The exposure is an observed release workload. Keep the original records
// as inputs instead of copying thresholds into the pressure driver.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';

const origin = '../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/';
const digest = createHash('sha256');
function history(arch) {
  const bytes = readFileSync(new URL(origin+'49-reload-'+arch+'.txt',import.meta.url));
  digest.update(bytes);
  const records = bytes.toString().split('\n').filter(line=>line.includes('RELOAD {'))
    .map(line=>JSON.parse(line.slice(line.indexOf('RELOAD {')+'RELOAD '.length)));
  assert.deepEqual(records.map(r=>r.phase),['ASDF','first','feature change','current','collected']);
  const [,first,replaced,warm,end] = records;
  assert.equal(end.arch,arch);
  assert.equal(first.files.length,replaced.files.length);
  assert.equal(warm.files.length,0);
  const {linked,released} = end.native;
  return {files:first.files.length,population:end.programs,links:linked,live:linked-released};
}

const exposure = history('x64');
assert.deepEqual(exposure,history('arm64'));
export const plan = {...exposure,seed:digest.digest().readUInt32LE()};

function processCounts() {
  const {rss,heapTotal,heapUsed,external,arrayBuffers} = process.memoryUsage();
  const maps = readFileSync('/proc/self/maps','utf8').split('\n');
  const children = readFileSync('/proc/self/task/'+process.pid+'/children','utf8').trim();
  return {
    windows:maps.filter(l=>l.includes('/ctk-window-') && l.includes('.so') && l.includes('r-xp')).length,
    descriptors:readdirSync('/proc/self/fd').length,
    children:children ? children.split(/\s+/).length : 0,
    rss,heapTotal,heapUsed,external,arrayBuffers,peakKiB:process.resourceUsage().maxRSS,
  };
}

export async function measure(s) {
  const h = s.world.heap;
  h.collect();
  h.verify();
  const {heap,streams,native,programs,instructions,calls} = s.describe();
  const {linked,released,liveBytes,invocations} = native;
  const {openHandles,activeCalls,retainedCallbacks} = s.platform().describe();
  // A separate turn clears ordinary temporary compiler references.
  await setImmediate();
  globalThis.gc();
  return {
    utc:new Date().toISOString(),programs,instructions,calls,heap,streams,
    native:{linked,released,liveBytes,invocations},
    foreign:{openHandles,activeCalls,retainedCallbacks},host:processCounts(),
  };
}

export function source(name,stamp) {
  return `(defun ${name} (delta)
    (let ((cell (load-time-value (list ${stamp}) nil)))
      (values (incf (car cell) delta) ${stamp})))`;
}
