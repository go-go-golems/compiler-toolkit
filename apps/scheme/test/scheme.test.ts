import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile } from '../src/index.ts';

function example(name: string) {
  const file = '../examples/' + name + '.scm';
  return compile(readFileSync(new URL(file, import.meta.url), 'utf8'), file);
}
const run = (source: string) => compile(source).run();

test('mutual tails preserve their ordinary caller and parallel argument transfers', () => {
  const sample = example('01-mutual');
  assert.equal(sample.run(), -32664);
  assert.ok(sample.snapshots().some(fn => fn.lines.some(line => line.loc?.includes('01-mutual.scm'))));
  assert.equal(run('(let loop ((n 4) (a 1) (b 2)) (if (= n 0) a (loop (- n 1) b a)))'), 1);
});

test('primitive and syntax names refer to their lexical bindings', () => {
  assert.equal(example('02-shadow').run(), 42);
  assert.equal(run('(let ((if +)) (if 40 2))'), 42);
  assert.equal(run('(let ((n 5)) (let ((n 8) (x n)) (- n x)))'), 3);
  assert.equal(run('(let* ((n 4) (n (* n 3))) n)'), 12);
  assert.equal(run('(let ((x 5)) (let x ((a x)) a))'), 5);
});

test('a syntax template keeps definition-site bindings and introduces fresh temporaries', () => {
  assert.equal(example('03-hygiene').run(), 42);
  assert.equal(run('(define-syntax f (syntax-rules () ((_ x) (let ((t 1)) (+ t x))))) (let ((t 2)) (f (f t)))'), 4);
});

test('closures share one location per activation, including transitively captured cells', () => {
  assert.equal(example('04-shared').run(), 2);
  assert.equal(run('(let ((n 5)) (let ((make (lambda () (lambda () n)))) (let ((f (make))) (set! n 7) (f))))'), 7);
  assert.equal(run('(let ((x 2)) (let ((f (lambda () x))) (let ((x 7)) (f))))'), 2);
});

test('procedure values, internal definitions and recursive initialization', () => {
  assert.equal(example('05-higher-order').run(), 42);
  assert.equal(run('(letrec* ((a 6) (f (lambda () (* a a)))) (f))'), 36);
  assert.equal(run('((lambda (x) (define (f) (g)) (define (g) x) (f)) 8)'), 8);
  assert.equal(run('(define (fact n) (if (< n 2) 1 (* n (fact (- n 1))))) (fact 6)'), 720);
});

test('allocation grows linear memory while an escaping closure stays live', () => {
  assert.equal(example('06-growth').run(), 1);
});

test('only false takes the alternative, including after a conditional join', () => {
  assert.equal(example('07-branch').run(), true);
  assert.equal(run('(if #f 1 (if -1 7 2))'), 7);
  assert.equal(run('(not 0)'), false);
  assert.equal(run('(begin (if #true 0 1) (<= -2147483648 2147483647))'), true);
  assert.equal(run('(+ 2147483646 1)'), 2147483647);
  assert.throws(() => run('(+ 2147483647 1)'), /unreachable/);
});

test('reader and expansion diagnostics locate invalid source', () => {
  assert.throws(() => compile('; comment\n  (x)', 'sample.scm'), /sample\.scm:2:4: unbound identifier x/);
  assert.throws(() => compile('('), /1:1: missing \)/);
  assert.throws(() => compile(')'), /1:1: unexpected \)/);
  assert.throws(() => compile('(let ((n 1) (n 2)) n)'), /duplicate binding n/);
  assert.throws(() => compile('(lambda (x . y z) x)'), /expected one rest parameter/);
  assert.throws(() => compile('(import (other library)) 1'), /expected \(scheme base\)/);
  assert.throws(() => compile('(remainder 1)'), /expects 2 operands/);
  assert.throws(() => compile('2147483648'), /signed 32-bit/);
});

test('syntax patterns preserve empty rows, fixed suffixes, wildcards and lexical literals', () => {
  assert.equal(run(`(define-syntax rows
    (syntax-rules () ((_ (x ...) ... last) (list (list x ...) ... last))))
    (rows (1 2) () (3) 4)`), '((1 2) () (3) 4)');
  assert.equal(run(`(define-syntax choose
    (syntax-rules (tag) ((_ tag _) 'literal) ((_ a b) 'other)))
    (list (choose tag 42) (let ((tag 0)) (choose tag 42)))`), '(literal other)');
  assert.equal(run(`(define-syntax split
    (syntax-rules () ((_ (x ... last . rest)) '(last rest x ...))))
    (split (1 2 3 . four))`), '(3 four 1 2)');
  assert.throws(() => compile(`(define-syntax zip
    (syntax-rules () ((_ (x ...) (y ...)) (list (list x y) ...))))
    (zip (1 2) (3))`), /inconsistent repetition lengths/);
});
