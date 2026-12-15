import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Session } from '@go-go-golems/ctk-common-lisp';

import { realValue } from '../../../../../../apps/common-lisp/src/world/arithmetic.ts';
import { asFraction } from '../../../../../../apps/common-lisp/src/world/real.ts';

// One row per field. Signs, zero, carry, scale shifts, small and large
// exponents, rational input, and both formats cross the same controls.
const values = ['0.0', '-0d0', '0.125', '0.0625d0', '3.125d0', '1/8', '17', '-12.5', '2.375',
  '19.75', '99.875', '0.00125', '1.25d-20', '0.1', '9.9999d0', '123456.75', '5.125d17'];
const controls = ['~F', '~3F', '~4F', '~5F', '~8,2F', "~5,2,0,'*F", "~6,2,-2,'*,'_@F", "~,4,2F",
  '~E', '~11,3,2E', '~11,3,2,0E', '~11,3,2,-1E', '~11,3,2,2E', "~9,3,2,1,'*,'_,'X@E",
  '~G', '~12,4G', '~10,3,2G', '~$', "~2,4,9,'*:@$"];
const rows = controls.flatMap(control => values.map(value => '(format nil "' + control + '" ' + value + ')'));
const script = rows.map(x => '(format t "~A~%" ' + x + ')').join('\n');
const expected = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
  { input: script, encoding: 'utf8' }).split('\n');
assert.equal(expected.length, rows.length + 1);
const session = new Session();
try {

  let differences = 0, checked = 0, overflow = 0, ties = 0;
  const inputs = values.map(v => asFraction(realValue(session.world.heap, session.evaluate(v)[0])));
  // A field rounded to its last digit has absolute error <= half that
  // digit's place. Use exact integers to test this independently of SBCL.
  function check(input, control, actual, form) {
    if (/^\*+$/.test(actual)) { overflow++; return; }
    const match = /^([+-]?)(\d*)\.(\d*)(?:[eEdDfFX]([+-]?\d+))?$/.exec(actual.trim().replace(/[_*]/g, ''));
    assert(match, form + ': ' + actual);
    const [, sign, whole, fraction, exponent] = match;
    let [n, d] = input;
    if (control.includes(',-2,')) d *= 100n;
    else if (control === '~,4,2F') n *= 100n;
    const digits = BigInt(sign + (whole + fraction || '0'));
    const scale = Number(exponent ?? 0) - fraction.length;
    if (scale < 0) n *= 10n ** BigInt(-scale);
    else d *= 10n ** BigInt(scale);
    const delta = (digits * d - n) * 2n;
    assert(-d <= delta && delta <= d, form + ': ' + actual + ' exceeds half a last-place unit');
    if (delta === d || delta === -d) ties++;
    checked++;
  }

  for (const [i, form] of rows.entries()) {
    const actual = session.world.heap.text(session.evaluate(form)[0]);
    check(inputs[i % values.length], controls[Math.floor(i / values.length)], actual, form);
    if (/^\*+$/.test(actual) || /^\*+$/.test(expected[i])) assert.equal(actual, expected[i], form);
    if (expected[i] !== actual) {
      differences++;
      console.log('FIELD', JSON.stringify({ form, actual, reference: expected[i] }));
    }
  }
  console.log('FIELDS', JSON.stringify({ pairs: rows.length, matched: rows.length - differences, differences, checked, overflow, ties }));
} finally { session.close(); }
