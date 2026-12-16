import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const input = readFileSync(new URL('./01-class.lisp', import.meta.url), 'utf8');
const output = execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'],
  { input, encoding: 'utf8' });
console.log(output.trimEnd());
assert.match(output, /^ORDINARY \(25 :MS\)$/m);
assert.match(output, /^EQL \(8 :RAW\)$/m);
assert.match(output, /^DETACHED T CORRECTED \(25 :MS\)$/m);
assert.match(output, /^REVISED T :NEW \(25 :MS\)$/m);
const s = new Session(), w = s.world;
try {
  const show = printer(w);
  const run = form => s.evaluate(form, 'class-probe.lisp').map(word => show.print(word));
  const registered = output.split('\n').filter(row => row.startsWith('CLASS ')).map(row => row.split(' ')[1]);
  for (const name of registered) {
    const cls = w.types.requireClass(w.cl(name));
    assert.equal(w.types.className(cls), w.cl(name));
    assert.ok(w.types.classPrecedence(cls).includes(w.types.requireClass(w.t)), name);
  }
  console.log('INVENTORY', registered.length, registered.filter(name => w.types.findClass(w.cl(name)) !== undefined).join(' '));
  console.log('BINDINGS', run("(values (fboundp 'defclass) (fboundp 'defmethod) (fboundp 'slot-value))"));
  console.log('STORAGE', JSON.stringify(s.describe().heap));
  run('(defun traced (x) (lambda (n) (+ n x))) (defparameter *adder* (traced 4))');
  w.heap.collect();
  assert.deepEqual(run('(funcall *adder* 7)'), ['11']);
} finally { s.close(); }
