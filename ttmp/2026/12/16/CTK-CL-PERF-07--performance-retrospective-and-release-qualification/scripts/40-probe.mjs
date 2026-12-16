// Exercise the observer's actual host APIs before naming categories or interventions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getHeapSpaceStatistics, getHeapStatistics, getHeapCodeStatistics } from 'node:v8';

globalThis.gc();
const spaces = getHeapSpaceStatistics();
const stats = getHeapStatistics();
const code = getHeapCodeStatistics();
assert(spaces.length > 0);
for (const {space_name,space_size,space_used_size,physical_space_size} of spaces) {
  assert.equal(typeof space_name,'string');
  for (const bytes of [space_size,space_used_size,physical_space_size]) assert(Number.isSafeInteger(bytes));
}
const resident = () => Number(readFileSync('/proc/self/smaps_rollup','utf8').match(/^Rss:\s+(\d+) kB/m)[1]);
const before = resident();
const text = readFileSync('/proc/self/smaps','utf8');
const mappings = text.split('\n').filter(s=>/^[0-9a-f]+-[0-9a-f]+ /.test(s));
const fields = ['Rss','Private_Dirty','Anonymous','Size','AnonHugePages','LazyFree','Swap'];
for (const f of fields) assert.equal((text.match(new RegExp('^'+f+':','gm'))??[]).length,mappings.length);
const after = resident();
const log=console.log;
let seen=false;
console.log=(kind,...data)=>{ if(kind==='PROBE') seen=true; log(kind,...data); };
try {
  console.log('PROBE',JSON.stringify({arch:process.arch,node:process.version,case:process.argv[2],
    heapSizeLimit:stats.heap_size_limit,totalPhysical:stats.total_physical_size,codeBytes:code.code_and_metadata_size,
    spaces:spaces.map(s=>[s.space_name,s.space_size,s.physical_space_size]),mappingCount:mappings.length,
    v8Labels:mappings.filter(s=>s.includes('[anon:')&&/v8/i.test(s)).length,
    smapsBytes:text.length,readerRssKiB:after-before}));
} finally { console.log=log; }
assert(seen);
