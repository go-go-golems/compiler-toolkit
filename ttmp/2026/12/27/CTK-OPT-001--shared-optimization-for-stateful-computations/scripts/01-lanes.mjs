// From the CTK root with node --conditions=ctk-source
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
const {compiler,lowerSample} = await import(resolve('apps/circuit/src/index.ts'));
for (const distinct of [false,true]) {
  const step = distinct ? 'step' : 'x';
  const source = (distinct ? 'let step = 0; ' : '') +
    'let phase = 0; function tick(x) { "use kernel"; ' +
    (distinct ? 'step = step; ' : '') +
    'phase += ' + step + '; return phase; }';
  const g = compiler({js:source,strictZero:true});
  const {wasm} = lowerSample(g.get('opt').kernel);
  const m = new WebAssembly.Module(new Uint8Array(wasm));
  const {sample,memory} = new WebAssembly.Instance(m).exports;
  const state = new Float64Array(memory.buffer,16,distinct ? 4 : 2);
  state.set(distinct ? [2,3,0,10] : [0,10]);
  const result = new Float64Array(memory.buffer,64,2);
  for (const n of [1,2]) {
    sample(16,64,2);
    console.log(distinct?'per-lane':'shared',n,[...state],[...result]);
    assert.deepEqual([...result],[2*n,10+(distinct?3:2)*n]);
  }
}
