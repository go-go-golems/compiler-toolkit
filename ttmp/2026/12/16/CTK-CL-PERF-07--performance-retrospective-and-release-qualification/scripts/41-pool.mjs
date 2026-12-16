// Parent process. Child stdout contains V8 internals, so emit only the
// numerical counters and the workload's own JSON records after parsing.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const scale=process.argv[2], x64=process.arch==='x64';
const synthetic=scale==='probe';
assert(synthetic || scale==='release' || scale==='retain');
const worker=fileURLToPath(new URL(synthetic?'./41-probe.mjs':'./40-churn.mjs',import.meta.url));
const args=synthetic ? ['pool'] : ['native','cohort',scale,'pool'];
const option=x64?'--trace-gc-nvp':'--no-memory-pool';
const child=spawn(process.execPath,[...process.execArgv,'--expose-gc',option,worker,...args],
  {stdio:['ignore','pipe','ignore']});
let collections=0, recent, complete=0;
const marks=[];
createInterface({input:child.stdout}).on('line',line=>{
  const counter=line.match(/\bpool_total_chunks=(\d+)/);
  if (counter) {
    const local=Number(line.match(/\bpool_local_chunks=(\d+)/)?.[1]);
    const shared=Number(line.match(/\bpool_shared_chunks=(\d+)/)?.[1]);
    const total=Number(counter[1]);
    assert.equal(local+shared,total);
    recent={ordinal:++collections,local,shared,total};
    return;
  }
  const marker=line.match(/^MARK ([a-z]+)$/);
  if (marker) {
    if (x64) assert(recent,'missing collection counter before '+marker[1]);
    marks.push(marker[1]);
    console.log('CHUNKS',JSON.stringify({scale,step:marker[1],option,...recent}));
    recent=undefined;
    return;
  }
  const row=line.match(/^(SYNTHETIC|OPTIONS|START|RESIDENCY|SAMPLE|PAGES|END|MATCHED) (\{.*\})$/);
  if (row) {
    if (row[1]==='SYNTHETIC' || row[1]==='MATCHED') complete++;
    console.log(row[1],JSON.stringify(JSON.parse(row[2])));
  }
});
child.on('close',code=>{
  assert.equal(code,0);
  assert.equal(complete,synthetic ? 5 : 1);
  assert.deepEqual(marks,synthetic?['base','held','released','repeat','request']:['ordinary','pressure']);
  console.log('MONITORED',JSON.stringify({arch:process.arch,scale,option,collections}));
});
