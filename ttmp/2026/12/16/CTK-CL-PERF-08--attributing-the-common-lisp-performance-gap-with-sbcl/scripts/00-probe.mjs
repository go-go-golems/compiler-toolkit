// Verify the source-build boundaries before counting a restored service.
import assert from 'node:assert/strict';
import { Session, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

for (const engine of ['vm', 'native']) {
  const s = new Session();
  try {
    if (engine === 'native') s.use(native(nativeWindow));
    s.evaluate('(defun head-of (xs) (car xs))');
    s.use();
    const m = s.machine, h = s.world.heap, step = m.step, frames = new Set();
    let calls = 0, dispatch = 0, services = 0;
    const names = [];
    const row = m.hostCode();
    assert(row.size);
    const car = m.installed.get(s.world.cl('CAR'));
    const slot = -1 - Number(h.integerValue(h.get(car,0)));
    const lookup = m.host[slot];
    m.host[slot] = function(args,self) { ++calls; return lookup(args,self); };
    m.step = function(frame, op) {
      if (frame.executable) ++services;
      else ++dispatch;
      if (!frames.has(frame)) {
        frames.add(frame);
        const unit = this.programs.get(frame.pool);
        assert.equal(unit.program,frame.program);
        const {file,start,end} = unit.core.lambdas[frame.id].body.span;
        names.push([frame.id,frame.code.name === undefined ? null : s.world.symbol(frame.code.name).name,file,start,end]);
      }
      return step.call(this,frame,op);
    };
    const before = s.describe();
    assert.deepEqual(s.evaluate("(head-of '(42))"),[84n]);
    const after = s.describe();
    assert.equal(after.instructions - before.instructions,dispatch);
    assert.equal(after.native.regions - before.native.regions,services);
    assert.equal(calls,1);
    assert.equal(services>0,engine === 'native');
    assert(names.some(row=>row[1]==='HEAD-OF'));
    console.log('PROBE',JSON.stringify({engine,names,dispatch,services,calls}));
  } finally {s.close();}
}
