// Run under Gate, which supplies a bounded job timeout and local tool copies.
import assert from 'node:assert/strict';
import { observe as vm, hex, solcInput, word } from './02-reference.mjs';
import { fixtures, boundary, ops } from './04-corpus.mjs';

const [solc, runner, mode] = process.argv.slice(2);
const api = mode === '--reference' ? null : (await import('../../../../../../apps/evm/src/index.ts')).evm;
const plans = api ? {
  baseline: api.baseline,
  foldOnly: api.standard.derive('fold-only').use(p => p.steps().get('dce').disable()).seal(),
  dceOnly: api.standard.derive('dce-only').use(p => p.steps().get('fold').disable()).seal(),
  standard: api.standard,
  compact: (await import('./07-compact.mjs')).smaller(api)
} : {};
const labels = ['solc', ...Object.keys(plans)];
const encoding = { smaller:0, same:0, larger:0 };
const changes = { smaller:0, same:0, larger:0 };
const fullWords = { baseline:0, foldOnly:0, dceOnly:0, standard:0, compact:0 };
const totals = Object.fromEntries(labels.map(l => [l, { bytes:0, runtime:0, initGas:0, callGas:0 }]));
let programs=0, calls=0, creations=0, runs=0, failures=0, agreements=0;
const count = ops.flat().length;
function observe(...args) {
  ++runs;
  return vm(runner,...args);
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
    const original = g.get('ir');
    let size, standard;
    for (label of Object.keys(plans)) {
      if (label!=='baseline') g.set('plan',plans[label]);
      const code = hex(g.get('bytecode'));
      const listing = g.get('listing');
      assert.ok(listing.length);
      assert.equal(g.get('ir'),original);
      if (label==='baseline') size = code.length;
      if (label==='standard') ++changes[code.length < size ? 'smaller' : code.length > size ? 'larger' : 'same'];
      if (label==='standard') standard = code.length;
      if (label==='compact') ++encoding[code.length < standard ? 'smaller' : code.length > standard ? 'larger' : 'same'];
      if (f.name.endsWith('irOptimized')) {
        const pushes = listing.split('\n').filter(s=>s.includes(' PUSH32 '));
        fullWords[label] += pushes.length;
        console.log('PUSH32',f.name,label,JSON.stringify(pushes));
      }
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
console.log('encoding changes',JSON.stringify(encoding));
console.log('size changes',JSON.stringify(changes));
console.log('full words',JSON.stringify(fullWords));
console.log('totals',JSON.stringify(totals));
console.log('summary',JSON.stringify({programs,calls,creations,runs,agreements,failures}));
assert.equal(failures,0);
if (api) assert.equal(agreements,Object.keys(plans).length*calls);
