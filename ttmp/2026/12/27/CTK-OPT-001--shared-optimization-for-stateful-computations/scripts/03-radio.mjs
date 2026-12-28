// Run from CTK with node --conditions=ctk-source and the F12 root.
// Actual kernel and measured lengths, synthetic controls. No timing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const { compiler, sampleSchedule } = await import(resolve('apps/circuit/src/index.ts'));
const { pairedCaller } = await import(resolve(
  'apps/circuit/test/sample-caller.ts'));
const { decode } = await import(resolve('apps/wasm/src/binary.ts'));
const read = path => readFileSync(resolve(process.argv[2], path), 'utf8');
const js = read('book/kern/devloop/host/noise/radio-pair.js');
const trace = read('ttmp/2026/12/27/F12-NOISE-OPT--measure-and-optimize-' +
  'noise-synthesis/sources/note-lengths.jsonl');
const sleep = trace.trim().split('\n').map(JSON.parse)
  .find(r => r.body === 'radio' && r.move === 'sleep');
const k = compiler({js, strictZero:true}).get('opt').kernel;
const copies = sleep.rows.slice(-2).map(([, steps], i) => ({
  steps, accesses: [
    {allocation:'history', mode:'write', start:48*i, end:48*(i+1)},
    {allocation:'buf'+i, mode:'write', start:0, end:steps*2*8},
  ],
}));
const trial = {
  axis:'voice', packing:'trial', ordered:[], perInstance:k.shape.inputs,
  copies,
};
const g = sampleSchedule(k, trial);
const d = g.get('decision');
console.log('kernel SHA256', createHash('sha256').update(js).digest('hex'));
console.log('decision', JSON.stringify(d));
assert.equal(g.runs('pair'), 0);
const pair = g.get('pair'), single = g.get('single');
assert.deepEqual(pair.binding.stateNames,
  ['ph', 'pm', 'ls1', 'ls2', 'rs1', 'rs2']);
console.log('binding', JSON.stringify(pair.binding));
const N = pair.binding.states, O = pair.binding.outputs;
function instance({wasm}) {
  return new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
}
const kernel = instance(pair);
const {memory, run} = pairedCaller(kernel, k.shape.inputs.map(() => 'v128'));
const staged = new Float64Array(memory.buffer);
const packed = new Float64Array(kernel.memory.buffer, 0, 2*(N+O));
const reference = copies.map(() => instance(single));
const fields = reference.map(e => new Float64Array(e.memory.buffer,0,N+O));
// Distinct advancing oscillator phases. The step changes at a control
// boundary. Asymmetric coefficients expose a left/right swap.
function args(lane, step) {
  return [(lane+1)/16, lane+1, step<16 ? 1 : 0.5, 0.5,
    0.75, 0.25, 0.125, 0.5, 0.125, 0.0625];
}
for (let i = 0; i < d.pair; ++i) {
  for (const [lane, ref] of reference.entries()) {
    const x = args(lane, i);
    x.forEach((v, j) => staged[2*j + lane] = v);
    ref.sample(0, N*8, ...x);
  }
  run(0, N*16, 0);
  for (const [lane, values] of fields.entries())
    for (let j = 0; j < values.length; ++j)
      assert.equal(packed[2*j+lane], values[j]);
}
const snapshot = packed.slice();
for (const {copy, first, steps} of d.singles) {
  const ref = reference[copy], tail = instance(single);
  const data = new Float64Array(tail.memory.buffer, 0, N+O);
  for (let j = 0; j < N; ++j) data[j] = packed[2*j+copy];
  for (let i = first; i < first+steps; ++i) {
    const x = args(copy,i);
    tail.sample(0, N*8, ...x);
    ref.sample(0, N*8, ...x);
    for (let j = 0; j < N+O; ++j) assert.equal(data[j], fields[copy][j]);
  }
}
assert.deepEqual(packed, snapshot);
console.log('exact history and output fields', (N+O)*sleep.rows.slice(-2)
  .reduce((sum,[, steps]) => sum+steps, 0));
for (const {wasm,binding} of [pair, single]) {
  const body = decode(wasm).codes[0].body;
  console.log(binding.shape, wasm.length, 'bytes,', body.length,
    'decoded instructions,', body.filter(i => i.op==='call').length,'calls');
}
g.set('trial',{...trial, ordered:['shared RNG before materialization']});
assert.equal(g.get('pair'), null);
console.log('refusal', g.get('decision').reason);
