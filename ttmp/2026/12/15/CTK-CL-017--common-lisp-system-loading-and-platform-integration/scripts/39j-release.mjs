// Observe actual heap reachability after the synchronous call stack is gone.
// Numeric handles are weak observations unless explicitly registered as roots.
import assert from 'node:assert/strict';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native, Session } from '@go-go-golems/ctk-common-lisp';
import { sqlite, sqliteSource } from '@go-go-golems/ctk-common-lisp/node-sqlite';

const addon = sqlite(process.argv[2]).get('module');
const source = `
(defparameter *held* nil)
(defun exercise-release (mode)
  (handler-case
    (catch 'transfer
      (ctk-sqlite:with-database (db)
        (let (outer)
          (setf outer
            (lambda (row names)
              (watch db outer row names)
              (let (inner)
                (setf inner
                  (lambda (nested labels)
                    (watch db inner nested labels)
                    (case mode
                      (:hold (setf *held* (list db outer row names inner nested labels)) nil)
                      (:stop t)
                      (:throw (throw 'transfer :thrown))
                      (:return (return-from exercise-release :returned))
                      (:error (error "callback error"))
                      (otherwise nil))))
                (eq :stopped (ctk-sqlite:exec db "select 'inner' as s" inner)))))
          (ctk-sqlite:exec db "select 'outer' as s" outer))))
    (error () :caught)))`;

for (const mode of ['vm', 'native']) {
  const s = new Session(), { world } = s, { heap } = world;
  const seen = new Set();
  let callbacks = 0;
  try {
    if (mode === 'native') s.use(native(nativeWindow));
    addon.install(s);
    s.platform().install(world.intern('WATCH'), 4, args => {
      assert.deepEqual(args.map(x => heap.kind(x)), ['record','closure','vector','vector']);
      for (const x of args) seen.add(x);
      callbacks++;
      heap.collect();
      heap.verify();
      for (const x of seen) assert(heap.alive(x), 'collected inside callback');
      return [];
    });
    s.evaluate(sqliteSource, 'sqlite.lisp');
    s.evaluate(source, '39j-release.lisp');
    const run = world.package('COMMON-LISP-USER').find('EXERCISE-RELEASE');
    const live = () => {
      heap.collect();
      heap.verify();
      return Array.from(seen).filter(x => heap.alive(x)).length;
    };
    const cases = { HOLD:'COMPLETE', NORMAL:'COMPLETE', STOP:'STOPPED', THROW:'THROWN', RETURN:'RETURNED', ERROR:'CAUGHT' };
    for (const [op, expected] of Object.entries(cases)) {
      seen.clear();
      callbacks = 0;
      assert.deepEqual(s.call(run,world.keyword(op)), [world.keyword(expected)]);
      assert.equal(callbacks, 2);
      assert.equal(seen.size, 7); // one db, two closures, two rows, two label vectors
      s.platform().assertIdle();
      const { openHandles, activeCalls, retainedCallbacks } = s.platform().describe();
      assert.deepEqual([openHandles,activeCalls,retainedCallbacks], [0,0,0]);
      const kept = live();
      if (op === 'HOLD') {
        assert.equal(kept, seen.size);
        s.evaluate('(setf *held* nil)');
      } else assert.equal(kept, 0, mode + ' ' + op);
      const remaining = live();
      assert.equal(remaining, 0);
      console.log(mode, op, expected, { watched:seen.size, kept, remaining });
    }
    if (mode === 'native') assert(s.describe().native.invocations > 0);
  } finally { s.close(); }
}
