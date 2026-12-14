// Run under Gate, which supplies a bounded job timeout and local tool copies.
import assert from 'node:assert/strict';
import { execute, hex, solcInput, word } from './02-reference.mjs';
import { fixtures, boundary, ops } from './04-corpus.mjs';

const [solc, runner, mode] = process.argv.slice(2);
const api = mode === '--reference' ? null : (await import('../../../../../../apps/evm/src/index.ts')).evm;
const labels = api ? ['solc', 'baseline', 'standard'] : ['solc'];
const totals = Object.fromEntries(labels.map(l => [l, { bytes:0, runtime:0, initGas:0, callGas:0 }]));
let programs=0, calls=0, creations=0, runs=0, failures=0, agreements=0;
const count = ops.flat().length;
function observe(code, input, create = false, trace = false) {
  ++runs;
  const r = execute(runner, code, input, ['--statdump', ...(trace ? ['--trace','--trace.nomemory=false'] : []), ...(create ? ['--create'] : ['--dump'])]);
  assert.equal(r.status, 0, r.err);
  const gas = Number(r.err.match(/EVM gas used:\s+(\d+)/)?.[1]);
  assert.ok(Number.isSafeInteger(gas), r.err);
  const end = create ? -1 : r.out.lastIndexOf('}');
  const storage = {};
  if (!create) {
    const accounts = Object.values(JSON.parse(r.out.slice(0, end+1)).accounts);
    for (const a of accounts) for (const [k,v] of Object.entries(a.storage ?? {})) {
      assert.equal(accounts.length, 1);
      storage[k.slice(2)] = word('0x' + v.replace(/^0x/,''));
    }
  }
  const lines = r.out.slice(end+1).trim();
  const match = lines.match(/^(?:0x([0-9a-f]*))?\s*(?:error: (execution reverted|invalid opcode: INVALID))?$/);
  if (!match) throw Error('unexpected VM outcome ' + lines.slice(-200));
  const [, data='', error] = match;
  const outcome = !error ? 'return' : error.startsWith('invalid') ? 'invalid' : 'revert';
  const steps = trace ? r.err.split('\n').filter(l=>l.startsWith('{"pc":')).map(l=>JSON.parse(l)) : [];
  return { gas, steps, observation:{ data, storage, outcome } };
}

function measure(name, code, fixture) {
  const { create, calls } = fixture;
  assert.ok(code.length > 0 && !(code.length % 2));
  const bytes = code.length / 2;
  const stats = { bytes, runtime:bytes, initGas:0, callGas:0 };
  if (create) {
    ++creations;
    const init = observe(code,'',true);
    assert.equal(init.observation.outcome,'return');
    code = init.observation.data;
    assert.ok(code.length > 0);
    stats.runtime = code.length / 2;
    stats.initGas = init.gas;
  }
  const observations = calls.map(([input,expected]) => {
    const { observation, gas, steps } = observe(code,input,false,!!(fixture.logs || fixture.trace));
    if (fixture.logs) {
      const logs = steps.filter(s=>/^LOG[0-4]$/.test(s.opName)).map(s=>{
        const [offset,length,...topics] = [...s.stack].reverse();
        const start = Number(offset)*2+2;
        return { topics:topics.slice(0,Number(s.opName.slice(3))).map(word),
          data:s.memory.slice(start,start+Number(length)*2) };
      });
      assert.deepEqual(logs,fixture.logs);
    }
    if (fixture.trace) {
      const visited = steps.map(s=>s.op);
      for (const op of fixture.trace) assert.ok(visited.includes(op),op + ' absent from ' + visited);
    }
    if (expected) assert.deepEqual(observation, expected);
    else {
      assert.equal(observation.outcome, 'return');
      assert.deepEqual(observation.storage,{});
      assert.equal(observation.data.length, count * 64 * 2);
      const half = count * 64;
      assert.equal(observation.data.slice(0,half), observation.data.slice(half));
    }
    if (observation.outcome !== 'invalid') stats.callGas += gas;
    return observation;
  });
  if (totals[name]) for (const key of Object.keys(stats)) totals[name][key] += stats[key];
  if (!fixture.name.startsWith('words/')) console.log(fixture.name, name, JSON.stringify(stats));
  return observations;
}
for (const f of fixtures(solc)) {
  ++programs;
  calls += f.calls.length;
  let label='solc';
  try {
    const ref = measure(label,solcInput(solc,f.source).evm.bytecode.object,f);
    if (f.direct) {
      label = 'solidity';
      assert.deepEqual(measure(label,f.direct,f),ref);
    }
    if (!api) continue;
    label = 'baseline';
    const g = api.compiler(f.source, api.baseline);
    const saved = g.get('checked');
    for (label of ['baseline','standard']) {
      if (label==='standard') g.set('plan',api.standard);
      const code = hex(g.get('bytecode'));
      assert.ok(g.get('listing').length);
      assert.equal(g.get('checked'),saved);
      const actual = measure(label,code,f);
      assert.deepEqual(actual,ref);
      agreements += actual.length;
    }
  } catch (e) {
    ++failures;
    if (failures === 1 || !f.name.startsWith('words/')) console.error(f.name,label,String(e.stack).slice(0,1400));
  }
}
console.log('matrix',JSON.stringify({ boundary:boundary.map(String), ops:ops.flat() }));
console.log('totals',JSON.stringify(totals));
console.log('summary',JSON.stringify({programs,calls,creations,runs,agreements,failures}));
assert.equal(failures,0);
if (api) assert.equal(agreements,2*calls);
