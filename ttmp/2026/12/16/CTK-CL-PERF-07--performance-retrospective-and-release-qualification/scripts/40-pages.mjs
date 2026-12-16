import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getHeapSpaceStatistics, getHeapStatistics, getHeapCodeStatistics } from 'node:v8';
import { buildNodeAddon } from '@go-go-golems/ctk-run/native';

function addon() {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-pages-'));
  try {
    const src = fileURLToPath(new URL('./40-pages.c',import.meta.url));
    return createRequire(import.meta.url)(buildNodeAddon(join(dir,'observe.node'),['-std=c11',src]));
  } finally { rmSync(dir,{recursive:true}); }
}
const capture = addon();
const roles = ['heap','stack','window','file','exec','other'];
const fields = ['size','rss','anon','dirty','huge','lazy','swap','count'];
const allocator = ['arena','inuse','free','mapped','blocks'];
const data = new Float64Array(allocator.length+(roles.length+64)*fields.length);
export function sample() {
  capture(data);
  const stats = getHeapStatistics();
  const spaces = Object.fromEntries(getHeapSpaceStatistics().map(s=>[s.space_name,
    [s.space_size,s.space_used_size,s.physical_space_size]]));
  const code = getHeapCodeStatistics();
  const total = Object.fromEntries(fields.map(k=>[k,0]));
  const groups = {};
  for (let i=0; i<roles.length+64; i++) {
    const at = allocator.length + i*fields.length;
    const row = data.subarray(at,at+fields.length);
    if (!row[fields.indexOf('count')]) continue;
    const label = roles[i] ?? 'rw-'+(i-roles.length);
    groups[label]=Object.fromEntries(fields.map((k,j)=>[k,row[j]]));
    for (const key of fields) total[key]+=groups[label][key];
  }
  const libc = Object.fromEntries(allocator.map((k,i)=>[k,data[i]]));
  return {total,groups,libc,spaces,heap:{limit:stats.heap_size_limit,total:stats.total_heap_size,
    physical:stats.total_physical_size,used:stats.used_heap_size,external:stats.external_memory,
    malloc:stats.malloced_memory,code:code.code_and_metadata_size}};
}

if(process.argv[2]==='calibrate') {
  assert.throws(()=>capture(data.subarray(1)),/buffer/);
  sample();
  globalThis.gc();
  const before = sample(), empty=sample();
  const k = readFileSync('/proc/self/smaps_rollup','utf8');
  const rollup = Number(k.match(/^Rss:\s+(\d+) kB/m)[1])*1024;
  // The historical difference was 27–32 MiB. Touch the upper observed size.
  const control = new Uint8Array(32*2**20).fill(1);
  const after = sample();
  assert.equal(control[control.length-1],1);
  assert(after.total.rss > empty.total.rss && after.total.anon > empty.total.anon);
  console.log('CALIBRATION',JSON.stringify({node:process.version,arch:process.arch,before:before.total,
    empty:empty.total,rollup,known:control.length,after,libcBefore:empty.libc}));
}
