import assert from 'node:assert/strict';
import { backends, emit, measure, plan, withSession } from './92-session.mjs';

const actions = ['supply','abort','unhandled'];
const order = '(:NOTICED :OUTER-HANDLER (:CLEANUP :INNER))';
let reference;
for (const backend of backends) {
  const debug = await withSession(backend,async({s,h,integer,call,load,display})=>{
    load('92-debug.lisp');
    const base = await measure(s);
    let stops = 0, cleanups = 0, action, saved, traceDetail;
    s.debug(stop=>{
      ++stops;
      assert.equal(stop.describe().type,'SIMPLE-ERROR');
      assert.equal(stop.report(),'fault '+(cleanups+1));
      const frame = stop.frames().describe().find(x=>x.name==='RISKY');
      assert(frame && frame.file==='92-debug.lisp' && frame.end>frame.start);
      assert(frame.args.some(a=>a.name==='X' && a.value===String(cleanups)));
      assert(frame.locals.some(a=>a.name==='Y' && a.value===String(cleanups+1)));
      const choices = stop.restarts();
      const names = choices.describe().map(x=>x.name);
      assert.deepEqual(names,action==='unhandled' ? [] : ['SUPPLY','SUPPLY','ABORT']);
      const words = stop.evaluate('(list *scope* *cleanups* (reverse *order*))');
      h.collect();
      h.verify();
      assert.deepEqual(display(words),['(:INNER '+cleanups+' (:NOTICED :OUTER-HANDLER))']);
      if (action==='unhandled') return;
      traceDetail ??= {frame,names};
      assert.equal(choices.get('0').report(),'First');
      saved = choices.get('1');
      assert.equal(saved.report(),'Second');
      if (action==='abort') stop.evaluate('(abort)');
      else saved.invoke(words[0]);
      assert.fail('escaping restart returned');
    });
    for (let cycle=0;cycle<plan.files;cycle++) for (action of actions) {
      if (action==='unhandled') {
        assert.throws(()=>call('UNHANDLED',integer(cleanups)),new RegExp('fault '+(cleanups+1)+'(?![0-9])'));
      } else {
        const value = action==='abort' ? ':ABORTED' : '(:INNER '+cleanups+' (:NOTICED :OUTER-HANDLER))';
        assert.deepEqual(call('CHECKED',integer(cleanups)),[value,':OUTER',order,String(cleanups+1)]);
        assert.throws(()=>saved.invoke(),/expired/);
        saved = undefined;
      }
      ++cleanups;
      assert.equal(stops,cleanups);
      assert.deepEqual(call('SNAPSHOT'),[':TOP',order,String(cleanups)]);
    }
    const end = await measure(s);
    emit('DEBUG',backend,{...traceDetail,cycles:plan.files,actions,stops,cleanups,
      programs:[base.programs,end.programs],invocations:end.native.invocations-base.native.invocations});
    assert.equal(end.programs,base.programs);
    return {stops,cleanups,order};
  });
  const small = 2;  // Exercise a first element with a second occupied slot.
  const warm = ({load,call,integer})=>{
    load('92-budget.lisp');
    assert.deepEqual(call('PRESSURE',integer(small)),[String(small)]);
    assert.deepEqual(call('SNAPSHOT'),[':TOP','1','0','(:INSIDE 1)']);
  };
  const maxWords = await withSession(backend,async ctx=>{
    warm(ctx);
    return (await measure(ctx.s)).heap.capacityWords;
  });
  const pressure = await withSession(backend,async ctx=>{
    const {h,call,integer,s} = ctx;
    warm(ctx);
    const before = await measure(s);
    const signals = [];
    // CL-019 delivers the failed vector request to Lisp before the host
    // declines it. The Lisp handler observes it once, then the debugger.
    s.debug(stop=>{
      const { type, frames } = stop.describe();
      assert.equal(type,'STORAGE-CONDITION');
      assert.equal(stop.report(),'heap word limit exceeded');
      assert.ok(frames.some(frame=>frame.name==='PRESSURE' && frame.file==='92-budget.lisp'));
      h.collect();
      h.verify();
      signals.push(type);
    });
    let initial,final;
    for (let cycle=0;cycle<plan.files;cycle++) {
      h.collect();
      const n = maxWords-h.describe().usedWords+1;
      let error;
      try { call('PRESSURE',integer(n)); }
      catch (e) { error = e.message; }
      const stores = 2*cycle+2; // initial warm call, then pairs of refused and successful calls
      const snapshot = call('SNAPSHOT');
      h.collect();
      h.verify();
      initial ??= {n,error,snapshot,used:h.describe().usedWords};
      assert.match(error,/heap word limit exceeded/);
      assert.equal(signals.length,cycle+1);
      assert.deepEqual(snapshot,[':TOP',String(stores),String(cycle+1),'(:INSIDE '+stores+')']);
      assert.deepEqual(call('PRESSURE',integer(small)),[String(small)]);
      final = call('SNAPSHOT');
      assert.deepEqual(final,[':TOP',String(stores+1),String(cycle+1),'(:INSIDE '+(stores+1)+')']);
    }
    const after = await measure(s);
    emit('PRESSURE',backend,{maxWords,cycles:plan.files,initial,signals,final,
      used:[before,after].map(v=>v.heap.usedWords),invocations:after.native.invocations-before.native.invocations});
    assert.equal(signals.length,plan.files);
    assert.equal(after.programs,before.programs);
    assert.equal(h.describe().maxWords,maxWords);
    const positive = ctx.display(ctx.load('92-limit.lisp'));
    const following = call('SNAPSHOT');
    emit('STORAGE',backend,{positive,following});
    assert.deepEqual(positive,['STORAGE-CONDITION',String(plan.files+1)]);
    assert.deepEqual(following,[final[0],final[1],String(plan.files+1),final[3]]);
    assert.equal(signals.length,plan.files);
    return {signals,snapshot:initial.snapshot,final,positive,following};
  },{heap:{maxWords}});
  reference ??= {debug,pressure};
  assert.deepEqual({debug,pressure},reference);
}
