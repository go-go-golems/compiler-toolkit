import '../../../../../../apps/common-lisp/test/loop.test.ts';
import '../../../../../../apps/common-lisp/test/loop-plan.test.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const forms = [
  '(do ((a 1 b) (b 2 a) (n 1 (1- n))) ((zerop n) (values a b)))',
  '(do* ((a 1 b) (b 2 a) (n 1 (1- n))) ((zerop n) (values a b)))',
  '(do ((x 7) (y 7 nil) (c 0 (1+ c))) ((plusp c) (values x y)))',
  '(loop (return (values 1 2 3)))',
  '(loop for i from 6 downto 2 by 2 collect i)',
  '(loop for i downfrom 6 above 2 by 2 collect i)',
  '(loop for i below 5 by 2 collect i)',
  '(loop for i by 2 below 5 from 1 collect i)',
  '(loop for i from 1 to 3 and x = 0 then y and y = 1 then (+ x y) collect (list i x y))',
  '(loop for a in (list 1 2 3) for b = (+ a 1) collect b)',
  '(loop for x on (cons 1 (cons 2 3)) collect (car x))',
  '(loop for (a nil . c) in (list (list 1 2 3 4) (list 5)) collect (list a c))',
  '(loop for x across (make-array 7 :initial-contents (list 1 2 3 4 5 6 7) :fill-pointer 3) sum x)',
  '(loop for x in (list 3 4 5) for i from 0 when (oddp x) collect (cons i x) into hits sum x into total finally (return (values hits total)))',
  '(loop with i fixnum with f float with j of-type double-float return (list i (typep f (quote float)) (typep j (quote double-float))))',
  '(loop for i below 3 count (oddp i) sum i)',
  '(loop for i below 3 collect i append (list i) nconc (list i))',
  '(loop for i in (list -3 -5 -4) maximize i into a minimize i into b finally (return (values a b)))',
  '(loop for i below 3 if (and (plusp i) (+ i 5)) collect it else collect :no)',
  '(loop for i below 4 if (oddp i) if (= i 1) collect :one else collect :more end else collect :even)',
  '(loop named x for i from 0 when (= i 2) return (values i :stop) finally (return-from x :bad))',
  '(loop for i below 2 thereis (and (plusp i) :found) finally (return :absent))',
  '(loop for i below 3 always (evenp i) finally (return :bad))',
  '(loop repeat 0 never t)',
  '(loop for i from 2 until (> i 4) collect i)',
  '(loop for i from 0 do (when (= i 2) (loop-finish)) collect i finally (return (values i :done)))',
  '(let ((n 0)) (loop repeat (incf n 2) do (incf n) finally (return n)))',
  '(let ((n 0)) (loop for i below 0 for x = (incf n) collect x finally (return n)))',
  '(let ((n 0)) (loop for x = (incf n) for i below 2 collect x into r finally (return (values n r))))',
  '(let ((events nil)) (loop for x = (push :assign events) for i from (progn (push :start events) 0) below (progn (push :stop events) 1) initially (push :initial events) do (push :body events) finally (return (reverse events))))',
  '(let ((n 0)) (loop with a = (incf n) and b = (incf n) for x from a to b collect x))',
  '(loop with (a b) of-type (fixnum float) return (list a (floatp b)))',
  '(loop repeat 0 sum 3 into r of-type double-float finally (return (floatp r)))',
  '(loop repeat 1 do (loop-finish) finally (return (values)))',
  '(loop for i below 2 finally (return i))',
];
const expressions = forms.map(form =>
  "(handler-case (write-line (write-to-string (multiple-value-list (eval '" + form +
  ")) :pretty nil)) (error (e) (write-line (symbol-name (type-of e)))))").join('\n');
const expected = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
  { encoding: 'utf8', input: expressions + '\n' }).trimEnd().split('\n');
assert.equal(expected.length, forms.length);
for (const [i, form] of forms.entries()) console.log(JSON.stringify({ form, expected: expected[i] }));
const { Session, printer } = await import('@go-go-golems/ctk-common-lisp');
const compiler = new Session(), vm = new Session(), out = printer(vm.world);
const failures = [];
try {
  for (const [i, form] of forms.entries()) {
    try {
      const values = vm.load(compiler.compile(form, 'loop.lisp'));
      const actual = values.length ? '(' + values.map(v => out.print(v)).join(' ') + ')' : 'NIL';
      if (actual !== expected[i]) failures.push({ form, expected: expected[i], actual });
    } catch (err) { failures.push({ form, error: err.message }); }
  }
} finally { compiler.close(); vm.close(); }
for (const failure of failures) console.log('DIFF', JSON.stringify(failure));
console.log('SBCL comparison', forms.length - failures.length, 'of', forms.length);
assert.equal(failures.length, 0);
const { compareWork } = await import('./10-work.mjs');
for (const row of compareWork()) console.log('WORK', JSON.stringify(row));
