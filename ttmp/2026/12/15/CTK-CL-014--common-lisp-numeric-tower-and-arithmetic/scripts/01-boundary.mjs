// Run through Gate only. Print the baseline next to SBCL before filling the surface.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const atOne = (1n << 54n) + (1n << 30n) + 1n;
const power = 54n; // 1 + 2^-24 + 2^-54, just above the upper binary32 midpoint of 1
const digits = (atOne * 5n ** power).toString();
const token = digits[0] + '.' + digits.slice(1);
const host = Math.fround(Number(token));
assert.equal(host, 1);
assert.equal(-7n >> (1n << 64n), -1n);
assert.equal(7n >> (1n << 64n), 0n);
console.log('HOST', token, host, Math.fround(1 + 2 ** -23), Number.MIN_VALUE, -7n >> (1n << 64n));
const cases = [
  '(> ' + token + 'f0 1f0)', '(= 1/10 0.1d0)', '(/= 1 2 1d0)', '(/ #c(1 2) #c(1 -2))',
  '(float-sign (imagpart -2.0f0))', '(float-sign (imagpart (complex -2.0f0)))',
  '(eql -0f0 0f0)', '(integer-decode-float single-float-epsilon)',
  '(integer-decode-float double-float-negative-epsilon)', '(parse-integer "  -x" :junk-allowed t)',
  '(parse-integer "  22  " :junk-allowed t)', '(parse-integer "  22  ")',
  '(parse-integer "   " :junk-allowed t)', '(parse-integer "+" :junk-allowed t)',
  '(ldb (byte 9 600) -1)', '(setf (ldb (byte 3 1) *field*) 4)',
  '(upgraded-complex-part-type \'integer)', '(upgraded-complex-part-type \'ratio)',
  '(upgraded-complex-part-type \'rational)', '(upgraded-complex-part-type \'real)',
  '(typep #C(2 1) \'(complex float))',
];
const control = '(defparameter *field* 63)';
const lisp = '(progn ' + control + ' ' + cases.map(s =>
  '(handler-case (format t "~s~%" (multiple-value-list ' + s + ')) (error (c) (format t "~a~%" (type-of c))))').join('\n') + ')';
const oracle = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--non-interactive',
  '--eval', lisp], { encoding: 'utf8' }).trim().split('\n');
assert.equal(oracle.length, cases.length);
const session = new Session(), output = printer(session.world);
session.evaluate(control);
for (const [i, form] of cases.entries()) {
  let result;
  try { result = '(' + session.evaluate(form).map(x => output.print(x)).join(' ') + ')'; }
  catch (e) { result = e.message; }
  console.log('CASE', JSON.stringify({ form, reference: oracle[i], result }));
}
session.close();
