import { Session } from '../../../../../../apps/common-lisp/src/world/session.ts';
import { printer } from '../../../../../../apps/common-lisp/src/world/printer.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// xorshift32(13,17,5). Check unsigned coercion and the first values for a reproducible model.
let state = 1;
const next = () => {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return state >>> 0;
};
assert.deepEqual([next(), next(), next()], [270369, 67634689, 2647435461]);
const storage = new BigInt64Array(4);
storage.fill(13n, 1, 3);
assert.deepEqual(Array.from(storage), [0n, 13n, 13n, 0n]);
console.log('array model seed and bounded tagged fill confirmed');

const forms = [
  "(let ((x (make-array 2 :adjustable t))) (handler-case (adjust-array x 2 :fill-pointer t) (error () :error)))",
  "(let ((x (make-array 2 :fill-pointer 1 :adjustable t))) (values (eq x (adjust-array x 5 :fill-pointer nil)) (fill-pointer x)))",
  "(let ((x (make-array '(2 3) :adjustable t :initial-contents '((1 2 3) (4 5 6))))) (adjust-array x '(3 2) :initial-element 8) (values (aref x 0 0) (aref x 0 1) (aref x 1 0) (aref x 1 1) (aref x 2 0) (aref x 2 1) (array-dimensions x)))",
  "(let* ((x (make-array 2 :adjustable t :initial-element 7)) (y (make-array 1 :displaced-to x :displaced-index-offset 1))) (adjust-array x 4 :initial-element 3) (setf (aref x 1) 9) (values (aref y 0) (eq x (array-displacement y))))",
  "(let* ((x (make-array 4 :element-type 'bit :fill-pointer 1 :initial-contents #*0110))) (values (bit x 3) (bit-vector-p x) (simple-bit-vector-p x) (array-in-bounds-p x 3)))",
];
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + forms.map(form =>
    '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n')
}).trim().split('\n');
assert.equal(reference.length, forms.length);
forms.forEach((form, i) => console.log(JSON.stringify({ form, reference: reference[i] })));

for (const mode of ['0', '1']) {
  console.log('Storage invariants with TK_CHECKS=' + mode);
  execFileSync(process.execPath, ['--conditions=ctk-source', '--test',
    'apps/common-lisp/test/arrays-storage.test.ts', 'apps/common-lisp/test/arrays.test.ts',
    'apps/common-lisp/test/heap.test.ts'],
    { env: { TK_CHECKS: mode }, stdio: 'inherit' });
}

const session = new Session();
try {
  const output = printer(session.world);
  for (const [i, form] of forms.entries()) {
    const words = session.evaluate(form);
    const actual = '(' + words.map(x => output.print(x)).join(' ') + ')';
    assert.equal(actual, reference[i], form);
  }
  console.log(forms.length + ' reference array packets match SBCL');
} finally {
  session.close();
}
