import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planCalls } from '../src/calls.ts';
import { compile } from '../src/index.ts';

test('named let eliminates the recursive closure and preserves the outer initializer', () => {
  const app = compile('(let ((loop 42)) (let loop ((x loop)) (if (= x 0) x (loop (- x 1)))))');
  const plan = planCalls(app.core);
  assert.ok([...plan.omitted].some(x => x.name === 'loop'));
  assert.equal(app.run(), 0);
});

test('a lifted sibling relays a mutable capture through an escaping closure', () => {
  const app = compile(`(define (make x)
    (define (read-x) x)
    (define (next) (set! x (+ 1 (read-x))) (read-x))
    (lambda () (next)))
    (let ((a (make 10)) (b (make 19)))
      (let* ((u (a)) (v (b)) (w (a))) (list u v w)))`);
  const removed = [...planCalls(app.core).omitted].map(x => x.name);
  assert.ok(removed.includes('read-x') && removed.includes('next'));
  assert.equal(app.run(), '(11 20 12)');
});

test('a saved operator is read before its argument replaces the binding', () => {
  const app = compile(`(let ((f (lambda (x) (+ x 1))))
    (let ((a (f (begin (set! f (lambda (x) (+ x 2))) 19)))) (+ a (f 20))))`);
  assert.ok(![...planCalls(app.core).omitted].some(x => x.name === 'f'));
  assert.equal(app.run(), 42);
});

test('each trip around a self-loop installs a new mutable parameter cell', () => {
  const app = compile(`(let loop ((x 2) (prev (lambda () 0)))
    (if (= x 0) (begin (set! x 42) (prev))
        (loop (- x 1) (lambda () x))))`);
  assert.equal(app.run(), 1);
});

test('an unused variadic initializer still has a rest binding in its body', () => {
  assert.equal(compile('(let ((unused (lambda xs (car xs)))) 42)').run(), 42);
  assert.equal(compile('(let ((unused (lambda (x . xs) (cons x xs)))) 42)').run(), 42);
});

test('known and computed operators agree on rest lists and apply', () => {
  const app = compile(`(define (g x . xs) (cons x xs))
    (define (forward f args) (apply f 1 args))
    (list (g 1 2 3) (apply g '(1 2 3)) (forward g '(2 3)))`);
  assert.equal(app.run(), '((1 2 3) (1 2 3) (1 2 3))');
  assert.throws(() => compile('((lambda (x) x) 1 2)').run(), /unreachable/);
});

test('resuming an escaped continuation retains a lifted procedure’s lexical state', () => {
  const app = compile(`(let ((x 1) (resume #f))
    (define (add v) (+ x v))
    (let ((v (call/cc (lambda (k) (set! resume k) 0))))
      (if (= v 0) (begin (set! x 40) (resume 2)) (add v))))`);
  assert.equal(app.run(), 42);
});
