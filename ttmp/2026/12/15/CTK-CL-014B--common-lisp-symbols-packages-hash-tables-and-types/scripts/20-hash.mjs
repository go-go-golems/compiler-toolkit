import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Standard FNV-1a 64-bit check vector for the ASCII input 'hello'.
let hash = 0xcbf29ce484222325n;
for (const c of 'hello') hash = BigInt.asUintN(64, (hash ^ BigInt(c.charCodeAt(0))) * 0x100000001b3n);
assert.equal(hash, 0xa430d84680aabd0bn);
console.log('checked unsigned bigint multiplication and FNV-1a vector');

const forms = [
  "(let ((h (make-hash-table :size 0))) (values (hash-table-test h) (hash-table-count h) (> (hash-table-size h) 0)))",
  "(let ((h (make-hash-table :test #'equal))) (setf (gethash (list 1 2) h) nil) (gethash '(1 2) h :missing))",
  "(let ((h (make-hash-table :test 'equalp))) (setf (gethash (vector #\\a 2) h) :hit) (gethash (vector #\\A 2.0d0) h))",
  "(let ((h (make-hash-table :test 'equalp))) (setf (gethash 1/10 h) :hit) (gethash 0.1d0 h :absent))",
  "(let ((h (make-hash-table :test 'equalp))) (setf (gethash #C(3d0 -0d0) h) :hit) (gethash 3 h))",
  "(let ((h (make-hash-table)) (x 0)) (setf (gethash (incf x) h (incf x)) (incf x)) (values x (gethash 1 h)))",
  "(let ((h (make-hash-table))) (setf (gethash nil h) nil) (with-hash-table-iterator (next h) (values (multiple-value-list (next)) (multiple-value-list (next)) (multiple-value-list (next)))))",
  "(let ((h (make-hash-table :size 1))) (dotimes (i 16) (setf (gethash i h) i)) (maphash (lambda (k v) (if (oddp k) (remhash k h) (setf (gethash k h) (1+ v)))) h) (values (hash-table-count h) (gethash 12 h) (gethash 13 h :absent)))",
  "(let ((a (make-hash-table :test 'equal)) (b (make-hash-table :test 'equal))) (setf (gethash (list 1) a) 2 (gethash :x a) 4 (gethash :x b) 4.0 (gethash (list 1) b) 2) (values (equalp a b) (equal a b)))",
  "(let ((x (list 'a 'b))) (values (= (sxhash (list x x)) (sxhash (list (copy-list x) (copy-list x)))) (typep (sxhash x) '(integer 0 *))))",
];
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + forms.map(form =>
    '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n'),
}).trim().split('\n');
assert.equal(reference.length, forms.length);
forms.forEach((form, i) => console.log(JSON.stringify({ form, reference: reference[i] })));

import { Session } from '../../../../../../apps/common-lisp/src/world/session.ts';
import { printer } from '../../../../../../apps/common-lisp/src/world/printer.ts';

const session = new Session();
try {
  const output = printer(session.world);
  for (const [i, form] of forms.entries()) {
    const actual = '(' + session.evaluate(form).map(x => output.print(x)).join(' ') + ')';
    assert.equal(actual, reference[i], form);
  }
  console.log(forms.length + ' hash reference packets match SBCL');
} finally {
  session.close();
}

for (const mode of ['0', '1']) {
  console.log('Checking hash table invariants with TK_CHECKS=' + mode);
  execFileSync(process.execPath, ['--conditions=ctk-source', '--test', 'apps/common-lisp/test/hash-tables.test.ts'],
    { env: { TK_CHECKS: mode }, stdio: 'inherit' });
}
