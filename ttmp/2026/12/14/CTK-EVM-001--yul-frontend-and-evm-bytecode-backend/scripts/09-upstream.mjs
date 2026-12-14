import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { solcInput, hex, observe } from './02-reference.mjs';
import { checkLayout } from './11-layout.mjs';
import { evm } from '../../../../../../apps/evm/src/index.ts';
const [solc, manifest, runner] = process.argv.slice(2);
const files = JSON.parse(readFileSync(manifest,'utf8'));
// The reviewed run records the supported files individually. Do not compare emitted bytes,
// topic wording, diagnostic text, gas, or the order in which invalid inputs are diagnosed.
const reviewed = new Map(readFileSync(new URL('../sources/upstream-results.txt', import.meta.url),'utf8')
  .split('\n').filter(s=>s.startsWith('case ')).map(s=>{
    const row=JSON.parse(s.slice(5));
    return [row.path,row];
  }));
const groups = {};
const execution = {};
const observations = {};
const all = {};
const tally = (obj,key)=>obj[key]=(obj[key]??0)+1;
function compile(source) {
  const graph = evm.compiler(source);
  let phase = 'syntax';
  try {
    for (phase of ['syntax','checked','ir','optimized','stack','layout','bytecode']) graph.get(phase);
    const layout = graph.get('layout');
    graph.set('plan',evm.baseline);
    phase = 'baseline';
    graph.get('bytecode');
    return ['ok','',layout];
  } catch(e) {
    if (e instanceof TypeError || e instanceof RangeError) throw e;
    return [phase,e.message.split('\n')[0].slice(0,155)];
  }
}
for (const [path,text] of Object.entries(files)) {
  const section = path.split('/')[0];
  const source = text.split(/^\/\/ (?:----|====)/m)[0];
  let reference='ok',refcode;
  try {
    const result = solcInput(solc,source);
    refcode=result.evm.bytecode.object;
    assert.equal(typeof refcode,'string');
  } catch (e) {
    if (e instanceof TypeError || e instanceof assert.AssertionError) throw e;
    reference=e.message.split('\n').slice(0,2).join(' ').slice(0,200);
  }
  const [stage, reason, layout] = compile(source);
  const code = layout && hex(layout.bytes);
  const key = reference === 'ok'
    ? stage==='ok' ? 'bothEmit' : 'ctkReject'
    : stage==='ok' ? 'ctkOnly' : 'bothReject';
  tally(groups[section]??={},key);
  tally(all,key);
  let run;
  if (runner && key==='bothEmit') {
    if (!refcode.length || !code.length) run='empty-code';
    else if (!/^[0-9a-f]+$/.test(refcode)) run='link-required';
    else {
      const vm = bytes => {
        try { return observe(runner,bytes).observation; }
        catch(e) {
          if (e.message.startsWith('unexpected VM outcome')) {
            const limit = e.message.match(/out of gas|gas uint64 overflow|stack limit reached/);
            if (limit) return {outcome:'resource-limit', limit:limit[0]};
          }
          if (e.message==='unexpected VM outcome error: return data out of bounds')
            return {outcome:'returndata-bounds',data:'',storage:{}};
          return {outcome:'inconclusive', reason:e.message.slice(0,140)};
        }
      };
      const a = vm(refcode), b = vm(code);
      const pair = (a.limit ?? a.outcome) + ' vs ' + (b.limit ?? b.outcome);
      tally(observations,pair);
      if (a.outcome==='resource-limit' || b.outcome==='resource-limit') {
        run='resource-limit';
        console.log('limit',pair,path);
      }
      else if (a.outcome==='inconclusive' || b.outcome==='inconclusive') run='inconclusive';
      else {
        try { assert.deepEqual(a,b); run='equal'; } catch {
          run=checkLayout(path,layout,b) ? 'layout-observed' : 'different';
        }
      }
      if (run==='different'||run==='inconclusive') console.log('details',path,JSON.stringify(a).slice(0,250),JSON.stringify(b).slice(0,250));
    }
    tally(execution,run);
  }
  console.log('case',JSON.stringify({path,key,stage,reason,reference,run}));
  const old = reviewed.get(path);
  assert.ok(old,path);
  if (old.key==='bothEmit' || old.key==='bothReject') assert.equal(key,old.key,path);
  if (old.key==='ctkOnly') assert.equal(stage,'ok',path);
  if (runner && ['equal','layout-observed'].includes(old.run)) {
    assert.ok(run==='equal'||run==='layout-observed',path+' lost execution coverage');
  }
}
console.log('groups',JSON.stringify(groups));
console.log('pairs',JSON.stringify(observations));
console.log('execution',JSON.stringify(execution));
console.log('all',JSON.stringify(all));
assert.equal(execution.different ?? 0,0);
assert.equal(execution.inconclusive ?? 0,0);
assert.equal(Object.keys(files).length,1265); // All .yul members in the pinned archive.
