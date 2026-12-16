// Gate supplies the same dependency snapshot and SBCL as the other numeric suites.
// Use exact eighths so all residual positions survive conversion to either precision.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Session } from '@go-go-golems/ctk-common-lisp';
import { realValue } from '../../../../../../apps/common-lisp/src/world/arithmetic.ts';
import { asFraction, isFloat } from '../../../../../../apps/common-lisp/src/world/real.ts';

const rules = ['floor', 'ceiling', 'round', 'truncate'];
const rows = [];
for (const rule of rules) for (const qsign of [1, -1]) for (const bsign of [1, -1])
for (const base of [2, 3]) for (const step of [0, 3, 4, 5, 7]) {
  for (const floating of [false, true]) for (const tag of ['R', 'S', 'D']) {
    // A non-dyadic divisor exercises rational cancellation. In the floating
    // cases make only one operand a float, alternating sides at each sign.
    const den = tag === 'R' ? 13 : 2, num = bsign * (tag === 'R' ? 17 : 3);
    const b = [num, den], a = [qsign * num * (base * 8 + step), den * 8];
    const literal = ([n,d], convert) => tag === 'R' || !convert ? n + '/' + d :
      String(n/d) + (tag === 'S' ? 'f0' : 'd0');
    const op = floating ? 'f' + rule : rule;
    const form = '(' + op + ' ' + literal(a, qsign > 0) + ' ' + literal(b, qsign < 0) + ')';
    rows.push({ rule, tag, a: a.map(BigInt), b: b.map(BigInt), floating, form });
  }
}

const reference = execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'], {
  encoding: 'utf8', input: `
(defun wire (x)
  (let ((r (rational x)))
    (format t "~a:~d/~d" (typecase x (single-float "S") (double-float "D") (t "R"))
      (numerator r) (denominator r))))
(dolist (form '(${rows.map(row => row.form).join('\n')}))
  (multiple-value-bind (q r) (apply (first form) (rest form))
    (wire q) (write-char #\\Space) (wire r) (terpri)))`
}).trim().split('\n');
assert.equal(reference.length, rows.length);
const s = new Session(), h = s.world.heap;
const tagOf = x => !isFloat(x) ? 'R' : x.format === 'single' ? 'S' : 'D';
const wire = x => tagOf(x) + ':' + asFraction(x).join('/');
const abs = x => x < 0n ? -x : x;
const counts = {};
for (const [index, row] of rows.entries()) {
  const { rule, tag, a: [a, u], b: [b, v], floating, form } = row;
  const result = s.evaluate(form).map(word => realValue(h, word));
  assert.equal(result.length, 2, form);
  const [q, denom] = asFraction(result[0]), [r, d] = asFraction(result[1]);
  assert.equal(denom, 1n, form);
  assert.equal(tagOf(result[0]), floating ? tag === 'R' ? 'S' : tag : 'R', form);
  assert.equal(tagOf(result[1]), tag, form);
  // a/u = q*b/v + r/d. Independently verify this identity and each rule.
  assert.equal(a * v * d, q * b * u * d + r * u * v, form);
  assert(abs(r) * v < abs(b) * d, form);
  if (rule === 'round') {
    const gap = 2n * abs(r) * v - abs(b) * d;
    assert(gap < 0n || gap === 0n && q % 2n === 0n, form);
  } else if (r) {
    const direction = rule === 'floor' ? b : rule === 'ceiling' ? -b : a;
    assert(r * direction > 0n, form);
  }
  assert.equal(result.map(wire).join(' '), reference[index], form);
  const group = tag + (floating ? '/F' : '/integer');
  counts[group] = (counts[group] ?? 0) + 1;
}
s.close();
for (const count of Object.values(counts)) assert.equal(count, 4 * 2 * 2 * 2 * 5);
console.log('Paired quotient results, reconstruction, bounds, parity, sign and precision agree', rows.length, counts);
