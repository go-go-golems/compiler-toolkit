import '../../../../../../apps/common-lisp/test/types.test.ts';
import { Session, World, Heap, printer } from '@go-go-golems/ctk-common-lisp';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const prelude = [
  "(deftype window (&optional lo hi) (list 'integer lo hi))",
  "(deftype check-key (&key k) (list 'eql k))",
  "(deftype narrow () '(window 3 5))",
  "(define-condition indexed-failure (error) ((index :initarg :index :reader failure-index)))",
  "(defun indexed-positive (c) (plusp (failure-index c)))",
];
const compound = "(handler-case (failure-index (make-condition '(and indexed-failure (satisfies indexed-positive)) :index 7)) (error (c) (type-of c)))";
const boundary = "(values (typep 1/10 '(real (0.1d0) *)) (typep 0.1d0 '(real (1/10) *)))";
const forms = [
  "(values (typep 0 'window) (typep -1 '(window 0)) (typep '* 'check-key) (typep nil '(check-key :k nil)))",
  "(subtypep 'narrow '(integer (2) (6)))",
  "(subtypep '(window 2 5) '(window 3 5))",
  "(subtypep '(cons narrow string) '(cons integer vector))",
  "(subtypep '(array bit (2 *)) '(array * 2))",
  "(subtypep '(array bit (2 *)) '(array t 2))",
  "(subtypep 'integer '(satisfies oddp))",
  "(subtypep '(integer 1 1) 'bit)",
  "(typecase 3 (narrow (values :small 2)) (otherwise :outside))",
  "(subtypep '(complex integer) '(complex rational))",
  "(values (upgraded-complex-part-type 'integer) (upgraded-complex-part-type 'bit))",
  "(values (typep #c(1/2 1) '(complex integer)) (typep #c(5 1) '(complex bit)))",
  "(typep (make-condition 'indexed-failure :index 7) '(and indexed-failure (satisfies indexed-positive)))",
  compound, boundary,
];
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + prelude.join('\n') + '\n' + forms.map(form =>
    '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n'),
}).trim().split('\n');
assert.equal(reference.length, forms.length);

const session = new Session(new World(new Heap({stress: true, verify: true})));
const output = printer(session.world);
try {
  session.evaluate(prelude.join('\n'));
  for (const [i, form] of forms.entries()) {
    const actual = '(' + session.evaluate(form).map(x => output.print(x)).join(' ') + ')';
    console.log(JSON.stringify({form, reference: reference[i], actual, agrees: actual === reference[i]}));
    // 0.1d0 = 3602879701896397 / 36028797018963968, strictly greater than 1/10.
    // SBCL rejects this compound condition specifier. Require our initialized instance.
    assert.equal(actual, form === boundary ? '(NIL T)' : form === compound ? '(7)' : reference[i]);
  }
} finally { session.close(); }
await import('./30-matrix.mjs');
