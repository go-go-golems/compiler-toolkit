// Does ordinary JS growth leave resident pages after two ordinary collections?
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sample } from './40-pages.mjs';

const options=execFileSync(process.execPath,['--v8-options'],{encoding:'utf8'}).split('\n');
const names=options.map(row=>row.match(/^\s*--([a-z0-9-]+)/)?.[1]).filter(Boolean);
const relevant=names.filter(n=>/memory-pool|pool-memory|memory-reducer|page-pool|unmap|gc.*(free|memory)|compact-on-every|reduce-memory/.test(n));
console.log('OPTIONS',JSON.stringify({arch:process.arch,node:process.version,relevant}));
const observations=[];
function point(step) {
  if (process.argv[2]==='pool') console.log('MARK',step);
  const {total,groups,libc,spaces,heap}=sample();
  const rw=Object.entries(groups).filter(([k])=>k.startsWith('rw-')).map(([k,v])=>[k,v.count,v.rss]);
  observations.push({step,total,libc,spaces,heap,rw});
}
const width=1024, bytes=32*2**20;
sample();
globalThis.gc();
point('base');
const arrays=Array.from({length:bytes/(8*width)},()=>new Array(width).fill(1.5));
globalThis.gc();
point('held');
assert.equal(arrays.reduce((sum,a)=>sum+a[0]+a[width-1],0),3*arrays.length);
arrays.length=0;
globalThis.gc();
point('released');
globalThis.gc();
point('repeat');
globalThis.gc({type:'major',execution:'sync',flavor:'last-resort'});
point('request');
for(const record of observations) console.log('SYNTHETIC',JSON.stringify(record));
