import test from 'node:test';
import assert from 'node:assert/strict';
import { Registry, check, select, runtime, fragment, changed } from '../plugins/sdk.mjs';
import { planTask, executePlan, serial, topo, glob } from '../plugins/planner.mjs';
const fixture=()=>{
  const g=new Registry();
  for(const id of ['a','b','c'])g.check(id,c=>c.tags('unit').workspaces('mid').resources({minutes:0.1}));
  const ctx={catalog:g.checks,changed:async()=>['mid/src/a.ts'],history:{latest:()=>null}};
  return {g,ctx};
};
test('fragments, conditions, selectors, runtime mutations and deduplication',async()=>{
  const {g,ctx}=fixture();
  const f=fragment.plan('shared',p=>p.require(check('a')));
  g.task('x',t=>t.on('test',p=>p.use(f).require(check('a'))
    .when(changed('mid/**'),q=>q.require(check('b')))
    .mutate(runtime('add',(_ctx,d)=>d.require(check('c'))))));
  const plan=await planTask(g,g.tasks.get('x'),'test',ctx);
  assert.deepEqual(plan.steps.map(s=>s.requests[0].id),['a','b','c']);
  assert.equal(plan.steps[0].reasons.length,2);
  assert.doesNotThrow(()=>JSON.stringify(serial(plan)));
  assert.equal(glob('mid/*','mid/src/a.ts'),false);
});
test('budgets defer optional checks, never required checks',async()=>{
  const {g,ctx}=fixture();
  g.task('x',t=>t.on('test',p=>p.budget('1ms').require(check('a')).recommend(select().tag('unit'))));
  const plan=await planTask(g,g.tasks.get('x'),'test',ctx);
  assert.equal(plan.steps.length,1);
  assert.equal(plan.deferred.length,2);
});
test('unknown checks, empty required selectors and DAG cycles fail',async()=>{
  const {g,ctx}=fixture();
  g.task('bad',t=>t.on('test',p=>p.require(check('absent'))));
  await assert.rejects(planTask(g,g.tasks.get('bad'),'test',ctx),/unknown check/);
  g.task('empty',t=>t.on('test',p=>p.require(select().tag('absent'))));
  await assert.rejects(planTask(g,g.tasks.get('empty'),'test',ctx),/matched nothing/);
  assert.throws(()=>topo([{id:'a',after:[{id:'b',on:'pass'}]},{id:'b',after:[{id:'a',on:'pass'}]}]),/cycle/);
});
test('failed parents block dependents but append diagnostic descendants',async()=>{
  const {g,ctx}=fixture();
  g.task('x',t=>t.on('test',p=>p
    .step('first',s=>s.run(check('a')).onResult(runtime('diagnose',(_ctx,_result,d)=>d.step('diagnostic',s=>s.run(check('c')).diagnostic()))))
    .step('second',s=>s.run(check('b')).after('first'))));
  const plan=await planTask(g,g.tasks.get('x'),'test',ctx);
  const result=await executePlan(plan,ctx,async steps=>new Map(steps.map(s=>[s.id,{stepId:s.id,verdict:s.id==='first'?'fail':'pass'}])));
  assert.equal(result.verdict,'fail');
  assert.equal(result.results.find(r=>r.stepId==='second').verdict,'blocked');
  assert.equal(result.results.find(r=>r.stepId==='diagnostic').verdict,'pass');
});
test('semantic impact reaches transitive areas and event obligations',async()=>{
  const {g,ctx}=fixture();
  g.area('source',a=>a.files('mid/**').affects('consumer'));
  g.area('consumer',a=>a.verify('test',check('b')));
  g.task('x',t=>t.inferImpact(i=>i.fromChangedFiles().followAreaDependencies().includeAreaVerification())
    .obligation('proof',o=>o.due('test').satisfyWith(check('c')))
    .on('test',p=>p.require(check('a'))));
  const plan=await planTask(g,g.tasks.get('x'),'test',ctx);
  assert.deepEqual(plan.areas,['source','consumer']);
  assert.deepEqual(plan.steps.map(s=>s.requests[0].id),['a','b','c']);
});


test('focused Node runner reports named tests and fails an empty selection',async()=>{
  const {mkdtempSync,writeFileSync,readFileSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {fileURLToPath}=await import('node:url');
  const {spawnSync}=await import('node:child_process');
  const dir=mkdtempSync(join(tmpdir(),'gate-plugin-test-'));
  try {
    const fixture=join(dir,'fixture.test.mjs'), records=join(dir,'records.json');
    writeFileSync(fixture,"import test from 'node:test'; test('target',()=>{}); test('other',()=>{});");
    const runner=fileURLToPath(new URL('../plugins/node-runner.mjs',import.meta.url));
    const invoke=names=>spawnSync(process.execPath,[runner,'--records',records,'--file',fixture,'--names',names],{encoding:'utf8'});
    const matched=invoke('^target$');
    assert.equal(matched.status,0,matched.stderr);
    let record=JSON.parse(readFileSync(records,'utf8')).records[0];
    assert.equal(record.passed,1);
    assert.equal(record.detail.tests[0].name,'target');
    const missing=invoke('^does-not-exist$');
    assert.notEqual(missing.status,0);
    record=JSON.parse(readFileSync(records,'utf8')).records[0];
    assert.equal(record.passed,0);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
