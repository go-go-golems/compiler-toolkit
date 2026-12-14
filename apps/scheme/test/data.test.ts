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

test('fixed prefix, rest arguments and apply all use the tail dispatcher', () => {
  assert.equal(example('11-apply'), 42);
  assert.equal(run("((lambda args args) 'a 'b 'c)"), '(a b c)');
  assert.equal(run("((lambda (x . xs) xs) 1)"), '()');
  assert.equal(run("(apply + 10 '(1 2 3 4 5 6))"), 31);
  assert.equal(run("(apply (lambda (x y z) (+ x y z)) 10 '(20 12))"), 42);
  assert.equal(run("(let ((invoke apply)) (invoke car '((42))))"), 42);
  assert.equal(run("(apply list '(#t a 42))"), '(#t a 42)');
  assert.equal(run("(apply < '(1 2 3 4))"), true);
  assert.equal(run("(define (loop n) (if (= n 0) 42 (apply loop (list (- n 1))))) (loop 4096)"), 42);
  assert.throws(() => run("(apply (lambda (x) x) '(1 2))"), /unreachable/);
  assert.throws(() => run("(apply (lambda (x y . z) z) '(1))"), /unreachable/);
});

test('delayed stream values cache even a false result', () => {
  assert.equal(example('12-stream'), 42);
  assert.equal(run('(let* ((n 0) (p (delay (begin (set! n (+ 1 n)) #f)))) (list (force p) (force p) n))'), '(#f #f 1)');
});

test('generated labels intern with literals and templates retain nesting', () => {
  assert.equal(example('13-compiler'), true);
  assert.equal(run("(let ((x 7)) `(a `(b ,x ,,x) ,x))"), '(a (quasiquote (b (unquote x) (unquote 7))) 7)');
  assert.equal(run("(let ((xs '(1 2)) (append #f)) `(0 ,@xs 3 . ,(+ 2 2)))"), '(0 1 2 3 . 4)');
  assert.equal(run("(list (number->string -2147483648) (number->string 0) (number->string 2147483647))"),
    '("-2147483648" "0" "2147483647")');
  assert.equal(run('(eq? (string->symbol (string-append "a" "λ")) (string->symbol "aλ"))'), true);
  assert.equal(run('(string-append "x" "" "λ" "y")'), '"xλy"');
  assert.equal(run("(list (symbol? #f) (symbol? '()) (symbol? 'x) (string? 'x))"), '(#f #f #t #f)');
});

test('variadic library calls and rest bindings preserve operand order and freshness', () => {
  assert.equal(run("(append '(1 2) '() '(3) '(4 . 5))"), '(1 2 3 4 . 5)');
  assert.equal(run("(map + '(1 2 3) '(4 5 6) '(7 8 9))"), '(12 15 18)');
  assert.equal(run("(let ((x 0)) (for-each (lambda (a b) (set! x (+ x (* a b)))) '(2 3) '(4 5)) x)"), 23);
  assert.equal(run("(let ((xs (list 1 2 3 4 5))) (apply (lambda rest (set-car! (cdddr rest) 10)) xs) xs)"),
    '(1 2 3 4 5)');
  assert.equal(run("(let ((x (list 1 2 3))) (set-cdr! (cddr x) x) (list? x))"), false);
});

test('Boolean and symbol comparisons accept multiple arguments as procedures', () => {
  assert.equal(run("(apply boolean=? '(#f #f #f))"), true);
  assert.equal(run("(apply symbol=? '(a a b))"), false);
  assert.equal(run("(let ((eq? #f)) (symbol=? 'a (string->symbol \"a\") 'a))"), true);
});

test('list searches accept a key-first comparator and return existing list structure', () => {
  assert.equal(run("(member 3 '(1 2 4 5) <)"), '(4 5)');
  assert.equal(run("(let ((l '((1 a) (2 b)))) (eq? (cadr l) (assoc 2.0 l =)))"), true);
  assert.equal(run("(let ((l (make-list 3 'a))) (list-set! l 1 'b) l)"), '(a b a)');
  assert.equal(run('(length (make-list 0))'), 0);
});

test('map and for-each stop before reading past any exhausted list', () => {
  assert.equal(run("(map + '(1 2) '(3) '(4 5))"), '(8)');
  assert.equal(run("(map + '() '(1 2))"), '()');
  assert.equal(run(`(let ((xs (list 2)) (n 0))
    (set-cdr! xs xs)
    (for-each (lambda (x y) (set! n (+ n (* x y)))) xs '(1 2 3))
    n)`), 12);
});

test('vectors and bytevectors retain their layout and support overlapping slices', () => {
  assert.equal(run("(let ((v (vector 1 2 3 4))) (vector-copy! v 0 v 1) v)"), '#(2 3 4 4)');
  assert.equal(run("(let ((v (bytevector 0 255 4))) (bytevector-copy! v 1 v 0 2) v)"), '#u8(0 0 255)');
  assert.equal(run("(equal? #(a #(1) #u8(#xFF)) (vector 'a (vector 1) (bytevector 255)))"), true);
  assert.equal(run("(let ((v (vector 'a))) (list v v))"), '(#(a) #(a))');
  assert.equal(run("(let ((x 2)) `#(1 ,x ,@'(3 4)))"), '#(1 2 3 4)');
  assert.throws(() => run('(vector-ref #(1) -1)'), /unreachable/);
  assert.throws(() => run('(vector-ref #u8(1) 0)'), /unreachable/);
  assert.throws(() => run('(bytevector 256)'), /unreachable/);
  assert.throws(() => run('(make-vector 2147483647)'), /unreachable/);
  assert.throws(() => run('(let ((v (vector 0))) (vector-set! v 0 v) v)'), /cyclic vector/);
});

test('editing a scalar updates aliases and leaves interned symbols and copies intact', () => {
  assert.equal(run(`(let* ((s (string-append "abc" "")) (alias s)
                           (copy (string-copy s)) (sym (string->symbol s)))
    (string-set! s 0 #\\😀)
    (string-copy! s 1 s 0 2)
    (list alias copy sym (string-length s) (equal? alias "😀😀b")))`), '("😀😀b" "abc" abc 3 #t)');
  assert.equal(run('(string->list "Aλ😀B" 1 3)'), '(#\\λ #\\😀)');
  assert.equal(run('(utf8->string (string->utf8 "Aλ😀B") 1 7)'), '"λ😀"');
  assert.equal(run('(string-ci=? "Straße" "STRASSE" "strasse")'), true);
  assert.throws(() => run('(string-ref "λ" 1)'), /unreachable/);
});
