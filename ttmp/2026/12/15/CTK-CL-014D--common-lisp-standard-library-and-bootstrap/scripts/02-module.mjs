import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { Heap, Session, World, printer } from '@go-go-golems/ctk-common-lisp';

// An independent fixture. Neither source string is part of the boot image.
const raw = [
  ['helpers', `(defpackage #:ctk.library (:use #:cl)) (in-package #:ctk.library)
(defun ctk.library::adjust (x) (1+ x))
(defmacro ctk.library::next (x) (list 'ctk.library::adjust x))`],
  ['client', `(in-package #:common-lisp-user)
(defun scan (x) (ctk.library::next x))`],
];
const table = JSON.stringify(raw);
console.log('SOURCE', createHash('sha256').update(table).digest('hex'));
const views = JSON.parse(table);
assert.deepEqual(views, raw);
const compiler = new Session();
const compile = views.map(([file, text]) => {
  const unit = compiler.compile(text, file + '.lisp');
  compiler.load(unit);
  console.log('UNIT', JSON.stringify(unit.describe()));
  return unit;
});
compiler.close();
compiler.world.heap.collect();
for (const stress of [false, true]) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  try {
    const h = session.world.heap;
    const baseline = h.collect();
    for (const unit of compile) session.load(unit);
    const linked = h.collect();
    const display = printer(session.world);
    const run = text => session.evaluate(text).map(word => display.print(word));
    assert.deepEqual(run('(values (package-name *package*) (scan 5))'), ['"COMMON-LISP-USER"', '6']);
    assert.deepEqual(run('(defun ctk.library::adjust (x) (- x 1)) (scan 5)'), ['4']);
    console.log('LINK', JSON.stringify({ stress, allocations: linked.allocations - baseline.allocations,
      objects: linked.objects - baseline.objects, words: linked.usedWords - baseline.usedWords,
      collections: linked.collections - baseline.collections, program: '6/4' }));
  } finally { session.close(); }
}
