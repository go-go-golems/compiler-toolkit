// A small probe for a direct V8 pool-size counter. Never print raw traces.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const workload=`
globalThis.gc();
const arrays=Array.from({length:4096},()=>new Array(1024).fill(1.5));
globalThis.gc();
if(arrays.pop()[0]!==1.5) process.exit(2);
arrays.length=0;
globalThis.gc();
globalThis.gc();
globalThis.gc({type:'major',execution:'sync',flavor:'last-resort'});
`;
for(const flags of [['--trace-gc-verbose'],['--trace-gc-nvp']]) {
  const r=spawnSync(process.execPath,['--expose-gc',...flags,'-e',workload],{encoding:'utf8'});
  assert.equal(r.status,0);
  const lines=(r.stdout+'\n'+r.stderr).split('\n');
  const counters=lines.flatMap(line=>line.match(/\b[a-z_.]*pool[a-z_.]*=\d+|\b(?:pooled memory|unmapper|memory allocator)\s*:\s*[\d, a-z]+/gi)??[]);
  console.log('POOL',JSON.stringify({flags,arch:process.arch,version:process.version,counters,lines:lines.length}));
}
