import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

for (const op of ['exp','log','log2','sqrt','hypot','sin','cos','tan','asin','acos','atan','atan2','sinh','cosh','tanh','asinh','acosh','atanh','expm1','log1p','pow']) {
  const value = Math[op](1, 1);
  assert.ok(typeof value === 'number');
  console.log(op, value);
}
assert.ok(Math.abs(Math.hypot(3e200,4e200) - 5e200) <= Number.EPSILON * 5e200);
assert.equal(Math.atan2(-0,-1), -Math.PI);
assert.equal(Math.asinh(-0), -0);
assert.equal(Math.tanh(1e308), 1);
assert.equal(Math.log1p(1e-300), 1e-300);
assert.equal(Math.expm1(1e-300), 1e-300);
const print = source => execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--script'], { input: source, encoding: 'utf8' });
console.log(print(`(dolist (op '(abs signum phase log sqrt asin acos atan asinh acosh atanh))
  (dolist (x '(2d0 -2d0 -0d0 #c(-2d0 0d0) #c(-2d0 -0d0) #c(2d0 -0d0) #c(0d0 2d0) #c(-0d0 2d0)))
    (format t "~a ~s -> ~s~%" op x (handler-case (funcall op x) (error (e) (type-of e))))))
(dolist (form '((expt 0 1/2) (expt 0 #c(2 3)) (expt 0 0.0d0) (expt -2 3d0)
                (expt #c(2 3) 0) (expt 2 #c(0d0 0d0)) (conjugate #c(1d0 0d0))
                (signum #c(3 4)) (abs #c(3 4)) (sqrt 4) (atanh 1) (atan #c(0 1))
                (log 10 0) (log 2 1) (phase 0) (atan 0 0) (atan -0d0 -0d0)))
  (format t "~s -> ~s~%" form (handler-case (eval form) (error (e) (type-of e)))))`));
