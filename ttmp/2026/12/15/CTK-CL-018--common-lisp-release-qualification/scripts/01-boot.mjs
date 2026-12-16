import assert from 'node:assert/strict';
import { Session, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { withRegistry } from './02-registry.mjs';

const active = new Session();
try {
  const show = printer(active.world);
  assert.deepEqual(active.evaluate('(values 17 nil)').map(word=>show.print(word)),['17','NIL']);
  active.use(native(nativeWindow));
  active.evaluate('(defun next (n) (1+ n))');
  const before = active.describe().native.invocations;
  const answer = active.evaluate('(next 41)');
  assert.equal(show.print(answer[0]),'42');
  assert(active.describe().native.invocations > before);
  const data = active.image().entry('COMMON-LISP-USER','NEXT').save();
  const resumed = restore(data);
  try {
    const [word] = resumed.start(resumed.world.heap.integer(41n));
    assert.equal(printer(resumed.world).print(word),'42');
  } finally { resumed.close(); }
  console.log('GUIDE',process.version,process.arch,42,data.length);
} finally { active.close(); }

withRegistry(process.argv.slice(2),({s,entries})=>{
  const rt=s.world.package('REGRESSION-TEST');
  const [pending]=s.evaluate('(length (rt:pending-tests))');
  console.log('PENDING',printer(s.world).print(pending));
  s.evaluate('(setf *default-pathname-defaults* (truename #P"sandbox/"))');
  const first=entries.values().next().value;
  assert.equal(s.call(rt.find('DO-TEST'),first)[0],first);
  console.log('FIRST',s.world.symbol(first).name);
  s.world.heap.verify();
});
