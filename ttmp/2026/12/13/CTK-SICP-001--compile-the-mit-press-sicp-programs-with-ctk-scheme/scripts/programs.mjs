// Each range addresses the publisher's original source, inclusive and one-based.
// Keep driver expressions scalar for the existing native spec-host protocol.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../sources/' + name, import.meta.url), 'utf8');
const nil = "(define nil '())", bool = '(define false #f)\n(define true #t)';
const cases = [
  [1, 'sum-of-squares', '60-72', '(f 5)'],
  [1, 'absolute', '96-99', '(abs -8)'],
  [1, 'operator', '154-155', '(a-plus-abs-b 6 -8)'],
  [1, 'sqrt', '60 179-180 238-247', '(< (abs (- (square (sqrt 2)) 2)) 0.001)'],
  [1, 'factorial', '265-268', '(factorial 8)'],
  [1, 'fact-iter', '273-281', '(factorial 8)'],
  [1, 'fact-block', '284-290', '(factorial 8)'],
  [1, 'ackermann', '305-310', '(A 2 3)'],
  [1, 'fib', '331-335', '(fib 10)'],
  [1, 'fib-iter', '339-345', '(fib 20)'],
  [1, 'change', '350-367', '(count-change 25)'],
  [1, 'expt', '388-391', '(expt 2 12)'],
  [1, 'expt-iter', '395-403', '(expt 2 12)'],
  [1, 'fast-expt', '60 406-412', '(fast-expt 2 12)'],
  [1, 'gcd', '442-445', '(gcd 206 40)'],
  [1, 'prime', '60 452-464', '(and (prime? 199) (not (prime? 19999)))'],
  [1, 'modular', '60 411-412 469-476', '(expmod 5 117 19)'],
  [1, 'higher-order-sum', '520 539-559', '(+ (sum-cubes 1 10) (sum-integers 1 10))'],
  [1, 'fixed-point', '697-707', '(< (abs (- (fixed-point (lambda (x) (/ (+ x 2) 2)) 1.0) 2)) tolerance)'],
  [2, 'rational', '25-45 58-62', '(let ((a (make-rat 1 3)) (b (make-rat 1 6))) (and (equal-rat? (add-rat a b) (make-rat 1 2)) (equal-rat? (sub-rat a b) b) (equal-rat? (div-rat (mul-rat a b) a) b)))'],
  [2, 'list-ref', '217-220', "(list-ref '(1 4 9 16 25) 3)"],
  [2, 'length', '226-229', "(length '(2 3 5 7))"],
  [2, 'length-iter', '235-240', "(length '(2 3 5 7))"],
  [2, 'append', '246-249', "(equal? (append '(a b) '(c d)) '(a b c d))"],
  [2, 'scale-list', '283-287', "(equal? (scale-list '(1 3 5) 4) '(4 12 20))", nil],
  [2, 'map', '297-301', "(equal? (map (lambda (x) (* x x)) '(1 2 3)) '(1 4 9))", nil],
  [2, 'leaves', '355-359', "(count-leaves '((1 2) (3 (4 5))))"],
  [2, 'scale-tree', '410-414', "(equal? (scale-tree '(1 (2 3)) 3) '(3 (6 9)))", nil],
  [2, 'pipeline', '472-477 481-485 491-494 498-502', '(accumulate + 0 (filter odd? (enumerate-tree (list (enumerate-interval 1 5) (list 6 7)))))', nil],
  [2, 'fold-left', '570-576', "(fold-left - 20 '(1 2 3))"],
  [2, 'memq', '840-843', "(equal? (memq 'b '(a b c)) '(b c))", bool],
  [2, 'deriv', '875-896 902-914 924-938', "(equal? (deriv '(* x (+ x 3)) 'x) '(+ x (+ x 3)))"],
  [2, 'binary-tree', '994-1021', "(let ((t (adjoin-set 3 (adjoin-set 9 (adjoin-set 5 '()))))) (and (element-of-set? 3 t) (not (element-of-set? 7 t))))", bool],
  [3, 'withdraw', '43-48', '(let ((a (make-withdraw 100)) (b (make-withdraw 100))) (a 30) (b 10) (a 20))'],
  [3, 'account', '59-73', "(let ((a (make-account 50))) ((a 'deposit) 25) ((a 'withdraw) 30))"],
  [3, 'destructive-append', '365-372', "(let ((a (list 1 2)) (b (list 3))) (append! a b) (eq? (cddr a) b))"],
  [3, 'cycle', '369-372 386-388', "(let ((xs (make-cycle (list 'a 'b)))) (eq? xs (cddr xs)))"],
  [3, 'reverse', '394-401', "(equal? (mystery (list 1 2 3)) '(3 2 1))"],
  [3, 'queue', '474-503', '(let ((q (make-queue))) (insert-queue! q 7) (insert-queue! q 9) (delete-queue! q) (front-queue q))'],
  [4, 'definition', '99-102 115-135', "(let ((d '(define (f x) x))) (and (definition? d) (eq? (definition-variable d) 'f) (equal? (definition-value d) '(lambda (x) x))))", bool],
  [4, 'cond-expansion', '149-150 156-165 189-213', "(equal? (cond->if '(cond (a b c) (else d))) '(if a (begin b c) d))"],
  [4, 'procedure', '99-102 250-258', "(let ((f (make-procedure '(x) '(x) 'env))) (and (compound-procedure? f) (eq? (procedure-environment f) 'env)))", bool],
  [4, 'environment', '261-323', "(let ((e (extend-environment '(x) '(1) the-empty-environment))) (define-variable! 'y 10 e) (set-variable-value! 'x 32 e) (+ (lookup-variable-value 'x e) (lookup-variable-value 'y e)))"],
  [5, 'register', '237-251', "(let ((r (make-register 'val))) (set-contents! r 37) (get-contents r))"],
  [5, 'stack', '256-281', '(let ((s (make-stack))) (push s 3) (push s 4) (let ((a (pop s))) (- a (pop s))))'],
  [5, 'instruction', '405-415', "(let ((i (make-instruction '(assign x (const 3))))) (set-instruction-execution-proc! i (lambda () 3)) ((instruction-execution-proc i)))"],
  [5, 'register-sets', '1434-1443', "(equal? (list-difference (list-union '(a b) '(b c)) '(c)) '(a b))"],
  [5, 'instruction-sequence', '1116-1120 1402-1415', "(let ((s (make-instruction-sequence '(env) '(val) '(done)))) (and (needs-register? s 'env) (modifies-register? s 'val) (equal? (statements s) '(done))))"],
];

export const chapters = read('SHA256SUMS').trim().split('\n').map(row => {
  const [sha, file] = row.split(/ +/);
  const source = read(file);
  if (createHash('sha256').update(source).digest('hex') !== sha) throw Error('Changed source ' + file);
  return source.split('\n');
});

export const programs = cases.map(([chapter, name, ranges, expression, prelude = '']) => {
  const lines = chapters[chapter - 1];
  const sites = [];
  const bodies = ranges.split(' ').map(range => {
    const [from, to = from] = range.split('-').map(Number);
    for (let n = from; n <= to; n++) if (lines[n - 1].startsWith('(define ')) sites.push(n);
    return lines.slice(from - 1, to).join('\n');
  });
  const source = [';; SICP 2e, MIT Press, CC BY-SA 4.0. See sources/README.md.',
    ';; Chapter ' + chapter + ', lines ' + ranges, prelude, ...bodies, expression, ''].join('\n');
  return { chapter, name, ranges, sites, source };
});

if (import.meta.main) {
  const program = programs.find(p => p.name === process.argv[2]);
  if (program) process.stdout.write(program.source);
  else for (const p of programs) console.log(p.chapter, p.name, p.ranges);
}
