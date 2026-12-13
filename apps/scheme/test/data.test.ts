import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile } from '../src/index.ts';

const run = (source: string) => compile(source).run();
const example = (name: string) => run(readFileSync(new URL('../examples/' + name + '.scm', import.meta.url), 'utf8'));

test('quote keeps syntax as data, including dotted tails and nested quotation', () => {
  assert.equal(run("(let ((x 9)) '(+ x 3 'y . z))"), '(+ x 3 (quote y) . z)');
  assert.equal(run("(cons 'a 'b)"), '(a . b)');
  assert.equal(run("(eq? 'x (car '(x)))"), true);
  assert.equal(run("(list '() #t #f 'symbol \"a; (b)\")"), '(() #t #f symbol "a; (b)")');
  assert.throws(() => compile("'(a . b c)"), /expected one dotted tail/);
  assert.throws(() => compile("'"), /missing quoted datum/);
});

test('conditional tests and the selected branch evaluate once', () => {
  assert.equal(run('(let ((n 0)) (list (or (begin (set! n (+ n 1)) n) (error "bad")) n))'), '(1 1)');
  assert.equal(run("(cond ((memq 'x '(w x y)) => cadr) (else #f))"), 'y');
  assert.equal(run('(list (and) (or) (and 1 2 3) (or #f 0 1) (cond ((+ 2 3))))'), '(#t #f 3 0 5)');
  assert.equal(run('(and #f (error "bad"))'), false);
  assert.equal(run('(let ((or +)) (or 21 21))'), 42);
});

test('library procedures use their own bindings and can be shadowed', () => {
  assert.equal(run("(let ((car 0)) (map cadr '((x 1) (y 2))))"), '(1 2)');
  assert.equal(run("(let ((map +)) (map 21 21))"), 42);
  assert.equal(run("(length (reverse (append '(a b) '(c))))"), 3);
  assert.equal(run("(cdr (assoc 'key '((a . 1) (key . 42))))"), 42);
  assert.equal(run("(let ((x '(1 2))) (list (eq? x x) (eq? x (list 1 2)) (equal? x (list 1 2))))"), '(#t #f #t)');
  assert.equal(example('08-derivative'), true);
});

test('mutation preserves aliases, including cycles within the program', () => {
  assert.equal(example('09-queue'), 42);
  assert.equal(run("(let* ((x (cons 1 2)) (y x)) (set-car! x 40) (+ (car y) (cdr y)))"), 42);
  assert.equal(run("(let ((x (cons 0 1))) (set-cdr! x x) (eq? x (cdr x)))"), true);
  assert.throws(() => run("(let ((x (cons 0 1))) (set-cdr! x x) x)"), /cyclic pair/);
  assert.throws(() => run("((cons 0 1))"), /unreachable/);
  assert.throws(() => run("(car (lambda () 0))"), /unreachable/);
});
