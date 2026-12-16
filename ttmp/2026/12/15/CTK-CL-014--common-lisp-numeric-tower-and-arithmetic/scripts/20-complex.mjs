import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { elementary } from '../../../../../../apps/common-lisp/src/world/complex.ts';
import '../../../../../../apps/common-lisp/test/complex.test.ts';

// Both precision levels, four quadrants, both sides of unit magnitude
// and the vertical lines through ±1. Exact powers, singularities and
// signed-zero axes have separate analytic unit tests.
const cases = [];
for (const format of ['single', 'double']) {
  const f = value => ({ format, value });
  const complex = (x, y) => ({ real: f(x), imag: f(y) });
  const real = x => ({ real: f(x) });
  for (const x of [-2, -1, -0.75, -0.125, 0.125, 0.75, 1, 2]) {
    for (const y of [-2, -0.75, -0.125, 0.125, 0.75, 2]) {
      const z = complex(x, y);
      for (const op of ['ABS','SIGNUM','CONJUGATE','PHASE','SQRT','EXP','LOG','SIN','COS','TAN',
                        'ASIN','ACOS','ATAN','SINH','COSH','TANH','ASINH','ACOSH','ATANH']) {
        cases.push([op, z]);
      }
      cases.push(['CIS', real(x + y)], ['ATAN', real(y), real(x)],
                 ['EXPT', z, complex(-0.25, 0.75)], ['LOG', z, complex(2, 0.5)]);
    }
  }
}

const literal = x => String(x.value) + (x.format === 'double' ? 'd0' : 'f0');
const term = z => z.imag ? '#C(' + literal(z.real) + ' ' + literal(z.imag) + ')' : literal(z.real);
const form = ([op, ...args]) => '(' + op + ' ' + args.map(term).join(' ') + ')';
const source = `
(defun emit (v)
  (multiple-value-bind (n e s) (integer-decode-float v)
    (format t "~a ~d ~d ~d" (if (typep v 'double-float) "double" "single") n e s)))
(dolist (row '(${cases.map(form).join('\n')}))
  (let ((value (apply (car row) (cdr row))))
    (emit (realpart value))
    (when (complexp value) (write-char #\\Space) (emit (imagpart value)))
    (terpri)))`;
const lines = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--script'], {
  input: source, encoding: 'utf8',
}).trim().split('\n');
assert.equal(lines.length, cases.length);
function bits(x, format) {
  return format === 'single' ? BigInt(new Uint32Array(new Float32Array([x]).buffer)[0])
    : new BigUint64Array(new Float64Array([x]).buffer)[0];
}
const results = new Map();
for (const [index, words] of lines.entries()) {
  const [op, ...args] = cases[index];
  const value = elementary(op, args, condition => assert.fail(condition + ' ' + form(cases[index])));
  const expected = words.split(' ');
  const parts = value.imag ? [value.real, value.imag] : [value.real];
  assert.equal(expected.length, parts.length * 4, form(cases[index]));
  for (const [i, part] of parts.entries()) {
    const [format, n, e, sign] = expected.slice(4 * i);
    const ref = Number(sign) * Number(n) * (2 ** Number(e));
    assert.equal(part.format, format, form(cases[index]));
    const distance = Math.abs(Number(bits(ref, format) - bits(part.value, format)));
    const key = format + '/' + op;
    const stats = results.get(key) ?? { fields: 0, equal: 0, maxUlp: 0, signs: 0 };
    stats.fields++;
    if (Object.is(ref, part.value)) stats.equal++;
    if (!Object.is(Math.sign(ref), Math.sign(part.value))) stats.signs++;
    if (distance > stats.maxUlp) {
      stats.maxUlp = distance;
      stats.worst = { input: form(cases[index]), axis: i, actual: part.value, sbcl: ref };
    }
    results.set(key, stats);
  }
}
// Regression bounds for this specific x64 corpus, measured in complex-grid.txt.
// Small components after cancellation have separate rational controls below.
for (const [key, stats] of results) {
  console.log(key, JSON.stringify(stats));
  assert.equal(stats.signs, 0, key);
  const limit = { 'single/LOG': 41, 'double/LOG': 18, 'single/EXPT': 21 }[key] ?? 4;
  assert.ok(stats.maxUlp <= limit, key);
}
console.log('Compared', cases.length, 'SBCL numeric packets with shape and precision checks');

// The two largest single-precision gaps occur after cancellation. Instead
// of adopting a global tolerance, bound them by exact rational series.
const controls = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--script',
  import.meta.dirname + '/20-bounds.lisp'], { encoding: 'utf8' });
for (const row of controls.trim().split('\n')) {
  const [op, digits, n, e] = row.split(' ');
  const format = digits === '24' ? 'single' : 'double';
  const target = Number(n) * 2 ** Number(e);
  const index = cases.findIndex(([name, z, b]) => name === op && b && z.real.format === format
    && z.real.value === 1 && z.imag.value === (op === 'LOG' ? -0.75 : 0.75));
  const [, ...args] = cases[index];
  const value = elementary(op, args, c => assert.fail(c));
  const actual = (op === 'LOG' ? value.real : value.imag).value;
  const [, sn, se, ss] = lines[index].split(' ').slice(op === 'LOG' ? 0 : 4);
  const sbcl = Number(ss) * Number(sn) * 2 ** Number(se);
  const gap = x => Math.abs(Number(bits(x, format) - bits(target, format)));
  console.log('RATIONAL-BOUNDS', { op, format, target, actual, sbcl, actualUlp: gap(actual), sbclUlp: gap(sbcl) });
  // Bound regression against the independent first trial (complex-proof.txt).
  assert.ok(gap(actual) <= (format === 'single' ? 0 : op === 'LOG' ? 16 : 34));
}
