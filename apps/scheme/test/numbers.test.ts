import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile } from '../src/index.ts';

const run = (source: string) => compile(source).run();

test('left folds, identities and adjacent comparisons evaluate each operand once', () => {
  assert.equal(run('(list (+) (*) (- 7) (- 12 3 4) (* 2 3 7) (+ 1 2 3) (min 7 8 6) (max 1 2 3))'), '(0 1 -7 5 42 6 6 3)');
  assert.equal(run('(let ((i 0)) (list (< 1 (begin (set! i (+ i 1)) 2) 3) i))'), '(#t 1)');
  assert.equal(run('(list (<= 1 2 1) (> 9 4 -2) (= 3 3 3 4) (>= 5 5 3))'), '(#f #t #f #t)');
  assert.equal(run('(let ((f +)) (f 19 23))'), 42);
});

test('division follows the signed quotient, remainder and modulo conventions', () => {
  for (const x of [-13, -12, 12, 13]) for (const y of [-4, 4]) {
    const q = Math.trunc(x / y);
    assert.equal(run(`(list (quotient ${x} ${y}) (remainder ${x} ${y}) (modulo ${x} ${y}))`),
      `(${q} ${x - q * y} ${x - Math.floor(x / y) * y})`);
  }
  assert.equal(run('(list (/ 18 3 2) (/ 4) (/ 7 2) (gcd 206 40) (expt 2 10) (abs -7))'), '(3 1/4 7/2 2 1024 7)');
  assert.equal(run('(* 65536 65536)'), 4294967296);
  assert.equal(run('(quotient -2147483648 -1)'), 2147483648);
});

test('mixed numbers and boxed values retain their types under calls', () => {
  const source = readFileSync(new URL('../examples/10-newton.scm', import.meta.url), 'utf8');
  assert.equal(run(source), true);
  assert.equal(run('(list (integer? 1.5) (integer? 2.0) (number? 2.0) (number? #t) (eqv? 1.5 1.5))'), '(#f #t #t #f #t)');
  assert.equal(run('(list (truncate -1.7) (round 1.5) (floor -1.1) (ceiling .25) (sqrt 16) (zero? 0.0))'), '(-1 2 -2 1 4 #t)');
  assert.equal(run('(map (lambda (x) (* x x)) (list 0.5 2 3.5))'), '(0.25 4 12.25)');
  assert.equal(run('(sqrt (+ 9 16))'), 5);
});

test('mixed integer division retains exactness and both sign conventions', () => {
  assert.equal(run(`(list (exact? (remainder 7 2)) (inexact? (modulo 7 2.0))
    (call-with-values (lambda () (floor/ 7 -2)) list)
    (call-with-values (lambda () (truncate/ 7 -2)) list)
    (gcd) (gcd -12 18 27) (lcm) (lcm 0 0) (lcm 2 3 7))`), '(#t #t (-4 -1) (-3 1) 0 3 1 0 42)');
  assert.equal(run('(call-with-values (lambda () (exact-integer-sqrt 2147483647)) list)'), '(46340 88047)');
  assert.equal(run('(list (integer? +inf.0) (finite? +nan.0) (nan? -nan.0) (infinite? -inf.0))'), '(#f #f #t #t)');
});

test('large signed operations normalize back to immediates and agree with BigInt', () => {
  const inputs = [[2n ** 119n + 317n, 2n ** 64n - 1n], [-(2n ** 80n), 2147483649n],
    [2147483648n, -2147483648n], [-2147483649n, -32767n]];
  for (const [x, y] of inputs) {
    const expected = [x + y, x - y, x * y, x / y, x % y, (x % y + y) % y];
    assert.equal(run(`(let ((x ${x}) (y ${y}))
      (list (+ x y) (- x y) (* x y) (quotient x y) (remainder x y) (modulo x y)))`),
      '(' + expected.join(' ') + ')');
  }
  assert.equal(run('(vector-ref #(41 42) (+ #x10000000000000001 -18446744073709551616))'), 42);
  assert.equal(run('(eqv? (expt 2 80) 1208925819614629174706176)'), true);
});

test('reduced fractions participate in arithmetic and ties round to even', () => {
  assert.equal(run(`(list (/ 4 -6) (+ 1/6 1/3) (* 21/2 2/3) (- 1 9/5) (eqv? 2/4 1/2)
    (= 3/4 0.75) (denominator (/ 3 15)) (numerator -27/36) (round -5/2) (round 7/2))`),
    '(-2/3 1/2 7 -4/5 #t #t 5 -3 -2 4)');
  assert.equal(run('(exact 0.1)'), '3602879701896397/36028797018963968');
  assert.equal(run('(rationalize (exact -0.3) 1/10)'), '-1/3');
  assert.equal(run('(let ((n 0)) (list (/ (begin (set! n (+ n 1)) n) 3) n))'), '(1/3 1)');
});

test('complex arithmetic preserves exact components and distinguishes inexact zero', () => {
  assert.equal(run(`(list (+ 1+2i -1-2i) (* 1+i 1-i) (/ 1+i 1-i)
      (sqrt -4) (real? 3+0.0i) (real? 3+0i) (exact? 3+1/2i) #e1.25 #x#i10)`),
    '(0 2 0+i 0.0+2.0i #f #t #t 5/4 16)');
  assert.equal(run('(= (square (sqrt 3+4i)) 3+4i)'), true);
});

test('runtime conversion shares literal syntax and keeps the module arena live', () => {
  assert.equal(run(`(list (string->number "ff" 16) (string->number "#i#x1/10")
    (string->number "3/2+2i") (string->number "1 2")
    (number->string 255 16) (number->string 3/2) (number->string 0.125))`),
    '(255 0.0625 3/2+2i #f "ff" "3/2" "0.125")');
  const app = compile(`(let ((x (string->number "18446744073709551617")))
    (eq? (string->symbol (number->string (+ x 1))) (string->symbol "18446744073709551618")))`);
  const instance = app.instantiate();
  for (let i = 0; i < 2; i++) assert.equal(instance.invoke('main', [])[0], 6n);
});
