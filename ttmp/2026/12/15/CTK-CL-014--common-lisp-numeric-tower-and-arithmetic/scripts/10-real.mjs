import { floatOperation } from '../../../../../../apps/common-lisp/src/world/floats.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Confirm word extraction and reconstruction at both format edges before using them in the kernel.
assert.equal(new BigUint64Array(new Float64Array([Number.MIN_VALUE]).buffer)[0], 1n);
assert.equal(new BigUint64Array(new Float64Array([-0]).buffer)[0], 1n << 63n);
assert.equal(new Uint32Array(new Float32Array([2 ** -149]).buffer)[0], 1);
assert.equal(2 ** -1074, Number.MIN_VALUE);
assert.equal((2 ** 53 - 1) * 2 ** 971, Number.MAX_VALUE);
assert.equal(2n >> -5n, 64n);
assert.equal(-7n / -2n, 3n);
assert.equal(-7n % -2n, -1n);
console.log('bit and quotient identities OK');

const probe = execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--script'], {
  input: `
(dolist (x (list -0f0 -0d0 least-positive-single-float least-positive-double-float
                 1.0d0 0.1d0 most-positive-single-float))
  (format t "~s ~s ~s ~s ~s~%" x (float-precision x) (multiple-value-list (decode-float x))
          (multiple-value-list (integer-decode-float x)) (rationalize x)))
(dolist (f '(floor ceiling truncate round ffloor fceiling fround ftruncate mod rem))
  (dolist (x '(-4.0d0 4.0d0 -0d0 0d0 -0.5d0 0.5d0))
    (dolist (y '(2.0d0 -2.0d0))
      (format t "~s ~s ~s ~s~%" f x y (multiple-value-list (funcall f x y))))))
`, encoding: 'utf8',
});
console.log(probe);

// This probe uses only small exactly representable binary halves, signed
// zeros and integers. Preserve the D tag and zero sign of every packet item.
const decode = s => s.includes('d') ? { value: Number(s.replace('d','e')), format: 'double' } : [BigInt(s), 1n];
const mismatches = [];
let rows = 0;
for (const line of probe.split('\n')) {
  const match = /^([A-Z]+) (\S+) (\S+) \((.+)\)$/.exec(line);
  if (!match) continue;
  const [,op,x,y,expected] = match;
  const packet = floatOperation(op, [decode(x),decode(y)], kind => { throw Error(kind); });
  try { assert.deepEqual(packet, expected.split(' ').map(decode)); }
  catch (error) { mismatches.push(line); console.log(line, error.message); }
  rows++;
}
assert.equal(rows, 10 * 6 * 2);
assert.deepEqual(mismatches, []);
console.log(rows + ' signed division packets match SBCL');

for (const mode of ['0', '1']) {
  console.log('Checking both kernels and heap integration with TK_CHECKS=' + mode);
  execFileSync(process.execPath, ['--conditions=ctk-source', '--test', 'apps/common-lisp/test/real.test.ts',
    'apps/common-lisp/test/floats.test.ts', 'apps/common-lisp/test/heap.test.ts'],
    { env: { TK_CHECKS: mode }, stdio: 'inherit' });
}
