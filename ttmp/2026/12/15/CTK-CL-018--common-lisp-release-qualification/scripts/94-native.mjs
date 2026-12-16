import assert from 'node:assert/strict';
import { emit, plan, withSession } from './92-session.mjs';

// The current non-direct cases of world/native-abi.ts effect(), including
// operations that only suspend for certain kinds of lexical binding.
const effects = [
  'read','set','bind','function','call','global','ifBound','closure','defun',
  'specialDef','scope','leave','reserve','mvCall','mvBind','progv','catch',
  'block','tagbody','protect','cleanup','resume','go','return','throw','done',
].sort();
let reference;
for (const variant of ['vm','native','observed','unspecialized']) {
  const backend = variant==='vm' ? 'vm' : 'native';
  const observed = variant==='observed' || variant==='unspecialized';
  const specialized = variant==='observed' || variant==='native';
  const counts = {};
  let heap,entered=false,interrupt=false,stops=0,events=0,resumptions=0,invocations=0;
  function observe(event) {
    heap.collect();
    heap.verify();
    ++events;
    counts[event.op] = (counts[event.op]??0)+1;
    if (event.invoked) {
      ++invocations;
      if (event.entry>0) ++resumptions;
    }
    if (interrupt && event.op==='protect') entered=true;
    if (entered && event.op==='scope') {
      entered=false;
      ++stops;
      throw Error('observer stopped before scope');
    }
  }
  function configure(driver) {
    if (!specialized) driver.specialize(()=>false);
    if (observed) driver.observe(observe);
    return driver;
  }
  await withSession(backend,async({h,w,s,integer,call,load})=>{
    heap=h;
    const times = w.symbol(w.cl('*')).function;
    const original = w.retain(times.get());
    const plus = w.symbol(w.cl('+')).function.get();
    let writes=0,change=false;
    const history = [];
    const stats = ()=>s.describe().native;
    s.platform().install(w.intern('CHANGE-CELL'),1,([count])=>{
      assert.equal(h.integerValue(count),BigInt(++writes));
      if (change) times.set(plus);
      h.collect();
      h.verify();
      return [w.nil];
    });
    try {
      load('94-native.lisp');
      history.push(call('SUSPENDED',integer(3)),call('SUSPENDED',integer(2),integer(4)),call('JUMP'),call('MISSING-FUNCTION'));
      assert.deepEqual(history,[
        ['6','NIL','(3 2)','7','99','(:EXIT :ORDINARY)'],
        ['8','T','(2 4)','7','99','(:EXIT :ORDINARY :EXIT :ORDINARY)'],
        ['1','(1)'],[':UNDEFINED'],
      ]);
      const before=stats();
      const n=3; // n+n and n*n distinguish replacement and original operators.
      for (let i=0;i<plan.files;i++) for (change of [true,false]) {
        const prior = stats(), serial = writes+1;
        try {
          const packet = call('GUARDED',integer(n));
          assert.deepEqual(packet,[String(change ? n+n : n*n),String(serial)]);
          assert.equal(writes,serial);
          const after = stats();
          if (specialized) {
            assert.equal(after.misses-prior.misses,change ? 1 : 0);
            if (!change) assert(after.fast>prior.fast);
          } else assert.equal(after.misses+after.fast,0);
          if (!i) history.push(packet);
        } finally { times.set(original.get()); }
      }
      const guard=stats();
      assert.equal(writes,2*plan.files);
      let resumes=0;
      for (let i=0;i<plan.files;i++) {
        const before = counts.resume??0;
        if (observed) {
          interrupt=true;
          try { assert.throws(()=>call('PROTECTED-SCOPE',w.nil),/observer stopped before scope/); }
          finally { interrupt=false; }
          assert.equal(counts.resume-before,1);
          ++resumes;
          assert.equal(stops,resumes);
        } else {
          assert.deepEqual(call('PROTECTED-SCOPE',w.t),[':INTERRUPTED']);
        }
        h.collect();
        const witness=call('WITNESS');
        assert.deepEqual(witness,['((4 . 7) '+(2*i+1)+')']);
        assert.deepEqual(call('PROTECTED-SCOPE',w.nil),['NIL']);
        const next=call('WITNESS');
        assert.deepEqual(next,['(NIL '+(2*i+2)+')']);
        if (!i) history.push(witness,next);
      }
      const end=stats();
      emit('SERVICES',backend,{variant,history,counts,stops,resumes,events,resumptions,
        regions:end.regions,invocations:end.invocations,guard:{writes,
          misses:guard.misses-before.misses,fast:guard.fast-before.fast},
        missing:observed ? effects.filter(name=>!counts[name]) : []});
      if (observed) {
        assert.deepEqual(Object.keys(counts).sort(),effects);
        assert.deepEqual(counts,end.requests);
        assert.equal(events,end.regions);
        assert.equal(invocations,end.invocations);
        assert(resumptions>0);
      }
      reference ??= history;
      assert.deepEqual(history,reference);
    } finally {
      times.set(original.get());
      original.release();
    }
  },{configure});
}
