import { Session } from '@go-go-golems/ctk-common-lisp';
import assert from 'node:assert/strict';
import '../../../../../../apps/common-lisp/test/generics.test.ts';
import { execFileSync } from 'node:child_process';

const source = `
(defmethod sample ((x integer)) x)
(defmethod sample ((x (eql :x))) x)
(let ((f #'sample))
  (write-line (write-to-string
    (list (not (null (find-method f nil '(integer) nil)))
          (not (null (find-method f nil (list (find-class 'integer)) nil)))
          (not (null (find-method f nil '((eql :x)) nil)))))))
(define-method-combination unary :operator list :identity-with-one-argument t)
(defgeneric foo (x) (:method-combination unary))
(defmethod foo unary (x) (values x :primary))
(defmethod foo :around (x) (call-next-method))
(write-line (write-to-string (multiple-value-list (foo 2))))
(defmethod no-next-method ((g (eql #'sample)) m &rest args) (list :last args))
(defmethod sample ((x number)) (call-next-method))
(write-line (write-to-string (sample 1/2)))
`;
const results = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
  { encoding: 'utf8', input: source });
console.log('SBCL protocol examples', results.trimEnd().split('\n'));

let writes = '';
const s = new Session().output(chunk => { writes += chunk; });
try {
  s.evaluate(source);
  assert.equal(writes, results);
  console.log('VM and SBCL agree on FIND-METHOD, around pass-through and fallback packets');
} finally { s.close(); }
