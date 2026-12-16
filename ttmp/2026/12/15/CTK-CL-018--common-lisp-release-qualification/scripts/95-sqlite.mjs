import assert from 'node:assert/strict';
import { sqlite, sqliteSource } from '@go-go-golems/ctk-common-lisp/node-sqlite';
import { backends, emit, measure, plan, withSession } from './92-session.mjs';

const addon = sqlite(process.argv[3]).get('module');
const cases = {
  FINISH:[':COMPLETE'],
  STOP:[':STOPPED'],
  FAIL:[':ROW-ERROR','"row failure 1"'],
  THROW:['(#("1" "水🙂") #("id" "label"))','(#("3") #("n"))'],
};
let reference;
for (const backend of backends) await withSession(backend,async({s,w,h,load,call})=>{
  addon.install(s);
  const host = s.platform();
  const snapshots = [];
  function ownership() {
    const {openHandles,activeCalls,retainedCallbacks} = host.describe();
    return [openHandles,activeCalls,retainedCallbacks];
  }
  host.install(w.intern('COLLECT-ROW'),0,()=>{
    snapshots.push(ownership());
    h.collect();
    h.verify();
    return [w.nil];
  });
  s.evaluate(sqliteSource,'sqlite.lisp');
  load('95-sqlite.lisp');
  const base = await measure(s);
  const history = {};
  let cleanups=0,visits=0,next;
  for (let i=0;i<plan.files;i++) for (const [action,expected] of Object.entries(cases)) {
    const packet = call('QUERY',w.keyword(action));
    assert.deepEqual(packet,expected);
    host.assertIdle();
    assert.deepEqual(ownership(),[0,0,0]);
    const rows = action==='FINISH' ? 3 : 1;
    const events = snapshots.splice(0);
    visits+=events.length;
    const expectedEvents = Array.from({length:rows},()=>[[1,2,1],[1,3,2]]).flat();
    expectedEvents.push([1,1,0]); // only COLLECT-ROW remains active during cleanup
    assert.deepEqual(events,expectedEvents);
    history[action] ??= {packet,events};
    next = call('NEXT');
    assert.deepEqual(next,['"3.54.1"',String(rows),String(++cleanups)]);
    h.collect();
    h.verify();
    host.assertIdle();
    assert.deepEqual(ownership(),[0,0,0]);
  }
  const end = await measure(s);
  const result = {history,cleanups,visits,next,final:ownership()};
  emit('SQLITE',backend,{...result,programs:[base.programs,end.programs],
    descriptors:[base.host.descriptors,end.host.descriptors],invocations:end.native.invocations-base.native.invocations});
  assert.equal(end.host.descriptors,base.host.descriptors);
  assert.equal(end.programs,base.programs);
  reference ??= result;
  assert.deepEqual(result,reference);
});
