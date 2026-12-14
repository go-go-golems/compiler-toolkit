// Derived procedures are compiled as Scheme and resolved in the base scope.
// Expansion requests only definitions reachable from the source.
export const library = new Map<string, string>([
  ['equal?', '(lambda (x y) (or (eqv? x y) (and (pair? x) (pair? y) (equal? (car x) (car y)) (equal? (cdr x) (cdr y)))))'],
  ['length', '(lambda (xs) (let loop ((xs xs) (n 0)) (if (null? xs) n (loop (cdr xs) (+ n 1)))))'],
  ['reverse', "(lambda (xs) (let loop ((xs xs) (ys '())) (if (null? xs) ys (loop (cdr xs) (cons (car xs) ys)))))"],
  ['append', `(lambda lists
    (define (join xs tail) (if (null? xs) tail (cons (car xs) (join (cdr xs) tail))))
    (let loop ((xs lists))
      (cond ((null? xs) '()) ((null? (cdr xs)) (car xs))
            (else (join (car xs) (loop (cdr xs)))))))`],
  ['make-list', `(lambda (count . fill)
    (let ((item (if (null? fill) #f (car fill))))
      (let loop ((n count) (xs '()))
        (if (= n 0) xs (loop (- n 1) (cons item xs))))))`],
  ['list-set!', '(lambda (xs i value) (set-car! (list-tail xs i) value))'],
  ['list-copy', `(lambda (xs)
    (if (pair? xs) (cons (car xs) (list-copy (cdr xs))) xs))`],
  ['map', `(lambda (f xs . more)
    (cond ((null? xs) '())
          ((null? more) (cons (f (car xs)) (map f (cdr xs))))
          ((memq '() more) '())
          (else (cons (apply f (car xs) (map car more))
                      (apply map f (cdr xs) (map cdr more))))))`],
  ['for-each', `(lambda (f xs . more)
    (cond ((null? xs) #f)
          ((null? more) (f (car xs)) (for-each f (cdr xs)))
          ((memq '() more) #f)
          (else (apply f (car xs) (map car more))
                (apply for-each f (cdr xs) (map cdr more)))))`],
  ['list-tail', '(lambda (xs i) (if (= i 0) xs (list-tail (cdr xs) (- i 1))))'],
  ['list-ref', '(lambda (xs i) (car (list-tail xs i)))'],
  ['list?', `(lambda (xs)
    (let loop ((slow xs) (fast xs))
      (cond ((null? fast) #t) ((not (pair? fast)) #f)
            ((null? (cdr fast)) #t) ((not (pair? (cdr fast))) #f)
            ((eq? (cdr slow) (cddr fast)) #f)
            (else (loop (cdr slow) (cddr fast))))))`],
  ['positive?', '(lambda (x) (> x 0))'],
  ['negative?', '(lambda (x) (< x 0))'],
  ['even?', '(lambda (x) (= 0 (remainder x 2)))'],
  ['odd?', '(lambda (x) (not (even? x)))'],
  ['abs', '(lambda (x) (if (< x 0) (- x) x))'],
  ['gcd', '(lambda (x y) (if (= 0 y) (abs x) (gcd y (remainder x y))))'],
  ['expt', '(lambda (b n) (cond ((= n 0) 1) ((< n 0) (/ 1 (expt b (- n)))) ((even? n) (let ((x (expt b (quotient n 2)))) (* x x))) (else (* b (expt b (- n 1))))))'],
]);

// Boolean immediates and interned symbols both compare by identity.
for (const name of ['boolean=?', 'symbol=?'])
  library.set(name, `(lambda (a b . rest)
    (and (eq? a b)
         (let loop ((xs rest))
           (or (null? xs) (and (eq? a (car xs)) (loop (cdr xs)))))))`);

for (const name of ['member', 'assoc']) {
  const key = name === 'member' ? '(car xs)' : '(caar xs)';
  const found = name === 'member' ? 'xs' : '(car xs)';
  library.set(name, `(lambda (x items . optional)
    (let ((same? (if (null? optional) equal? (car optional))))
      (let loop ((xs items))
        (cond ((null? xs) #f)
              ((same? x ${key}) ${found})
              (else (loop (cdr xs)))))))`);
}

for (const [suffix, test] of [['q', 'eq?'], ['v', 'eqv?']]) {
  const name = 'mem' + suffix;
  library.set(name, `(lambda (x xs) (cond ((null? xs) #f) ((${test} x (car xs)) xs) (else (${name} x (cdr xs)))))`);
  const assoc = 'ass' + suffix;
  library.set(assoc, `(lambda (x xs) (cond ((null? xs) #f) ((${test} x (caar xs)) (car xs)) (else (${assoc} x (cdr xs)))))`);
}

// Standard two-, three- and four-level selectors.
let selectors = ['a', 'd'];
for (let depth = 2; depth <= 4; depth++) {
  selectors = selectors.flatMap(s => ['a' + s, 'd' + s]);
  for (const s of selectors)
    library.set('c' + s + 'r', `(lambda (x) (c${s[0]}r (c${s.slice(1)}r x)))`);
}

// Private definitions are selected by the expander. A primitive in operator
// position emits directly. Its value position needs a closure of variable arity.
library.set('#list', '(lambda args args)');
library.set('#apply', `(lambda (f x . rest)
  (define (splice arg xs) (if (null? xs) arg (cons arg (splice (car xs) (cdr xs)))))
  (apply f (splice x rest)))`);
library.set('#string-append', `(lambda xs
  (let loop ((xs xs) (s "")) (if (null? xs) s (loop (cdr xs) (string-append s (car xs))))))`);
library.set('number->string', `(lambda (n)
  (define digits '("0" "1" "2" "3" "4" "5" "6" "7" "8" "9"))
  (let loop ((v n) (s ""))
    (let ((q (quotient v 10))
          (next (string-append (list-ref digits (abs (remainder v 10))) s)))
      (if (zero? q)
          (if (< n 0) (string-append "-" next) next)
          (loop q next)))))`);
for (const op of ['+', '*', '-', '/', 'min', 'max']) {
  const identity = op === '+' ? '0' : '1';
  const unary = op === '-' || op === '/' ? `(${op} a)` : 'a';
  const fold = `(let loop ((acc a) (xs rest))
    (if (null? xs) acc (loop (${op} acc (car xs)) (cdr xs))))`;
  library.set('#' + op, op === '+' || op === '*'
    ? `(lambda rest (let ((a ${identity})) ${fold}))`
    : `(lambda (a . rest) (if (null? rest) ${unary} ${fold}))`);
}
for (const op of ['=', '<', '>', '<=', '>='])
  library.set('#' + op, `(lambda (x y . rest)
    (let loop ((a x) (b y) (more rest))
      (and (${op} a b) (or (null? more) (loop b (car more) (cdr more))))))`);

library.set('#promise', `(lambda (thunk)
  (let ((ready #f) (result #f))
    (lambda ()
      (if ready result
          (let ((value (thunk)))
            (if ready result (begin (set! result value) (set! ready #t) value)))))))`);
library.set('force', '(lambda (promise) (promise))');
