import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

// Find a depth at which a direct host recursion fails on the target.
function depth(node) { return node === null ? 0 : 1 + depth(node.left); }
let node = null, i = 0;
try {
  for (let size = 1; ; size *= 2) {
    while (i < size) { node = { left: node }; i++; }
    assert.equal(depth(node), i);
  }
} catch (e) {
  assert(e instanceof RangeError);
  console.log('RECURSIVE', i, e.message);
}

const cases = [
  "(list (last '(a b . c) 0) (butlast '(a b . c) 0) (nbutlast (list* 'a 'b 'c) 0))",
  "(list (ldiff '(a b . c) 'x) (ldiff '(a b . c) 'c) (tailp 'c '(a b . c)))",
  "(sublis '((2 . hit)) 3 :test #'<)",
  "(let ((x (list 1))) (eq x (sublis nil x)))",
  "(tree-equal '(1) '(1) :test (constantly nil))",
  "(list (ecase t (t :yes)) (ecase 'otherwise (otherwise :yes)))",
];
console.log(execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'], {
  input: cases.map(c => '(print ' + c + ')').join('\n'), encoding: 'utf8',
}));
const s = new Session();
try {
  const unit = s.compile(`
    (defpackage #:ctk.library (:use #:cl))
    (in-package #:ctk.library)
    (defun last (x &optional (n 1)) (values x n))
    (defun test-key (value &key ((:test test) #'eql given))
      (values (funcall test value 4) given))
  `);
  s.load(unit);
  const out = printer(s.world);
  const run = src => s.evaluate(src).map(x => out.print(x));
  assert.deepEqual(run('(last 9)'), ['9', '1']);
  assert.deepEqual(run('(ctk.library::test-key 3 :test #\'<)'), ['T', 'T']);
  console.log('INHERITED DEFUN AND KEY SUPPLIED-P OK');
} finally { s.close(); }
