// Inspect ownership at specific GC boundaries. No change to the timed VM.
import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';

const s = new Session(), h = s.world.heap;
const registry = s.conditions.classes;
const held = [];
const release = h.roots(() => held);
const observe = phase => {
  const state = h.collect(), layouts = [...registry.layouts.values()];
  console.log('slots', JSON.stringify({ phase, allocations: state.allocations, objects: state.objects,
    liveWords: state.usedWords, definitions: registry.definitions.size,
    layouts: layouts.length, slots: layouts.reduce((n, k) => n + k.slots.size, 0),
    sharedNames: layouts.filter(k => k.locals !== undefined).length }));
};
let current, shared;
try {
  s.evaluate(`
    (defun publish ()
      (let ((capture (list :private)))
        (define-condition base ()
          ((common :allocation :class :initform capture)
           (a :initform 1) b (c :initform capture :initarg :c) (d :initform nil)))))
    (publish)
    (define-condition child (base) ())
    (defun fresh () (make-condition 'child :c 3))
    (defun common (obj) (slot-value obj 'common))`);
  const call = (name, ...args) => s.machine.call(s.world.intern(name), args)[0];
  const child = s.world.intern('CHILD');
  observe('defined');
  held.push(call('FRESH'), call('FRESH'));
  const original = registry.layouts.get(child).locals;
  const oldShared = call('COMMON', held[0]);
  observe('held');
  assert(h.alive(original) && h.alive(oldShared));
  for (const phase of ['first-edit', 'second-edit']) {
    call('PUBLISH');
    const fresh = call('FRESH');
    shared = call('COMMON', fresh);
    const prior = current;
    current = registry.layouts.get(child).locals;
    observe(phase);
    assert(h.alive(original), 'an old condition still owns its creation order');
    assert(!h.alive(oldShared), 'a name order cannot retain the previous class cell');
    if (prior !== undefined) assert(!h.alive(prior), 'the unobserved intermediate order must die');
    assert.equal(call('COMMON', held[0]), shared);
    assert.equal(call('COMMON', held[1]), shared);
    assert(!h.alive(fresh), 'no per-instance registry reference');
  }
  held.length = 0;
  observe('released');
  assert(!h.alive(original));
  assert(h.alive(current) && h.alive(shared));
} finally { release(); s.close(); }
observe('closed');
assert(!h.alive(current) && !h.alive(shared));
assert.equal(registry.layouts.size, 0);
assert.equal(registry.definitions.size, 0);
h.verify();
