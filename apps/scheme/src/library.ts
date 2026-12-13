// Derived procedures are compiled as Scheme and resolved in the base scope.
// Expansion requests only definitions reachable from the source.
export const library = new Map<string, string>([
  ['equal?', '(lambda (x y) (or (eqv? x y) (and (pair? x) (pair? y) (equal? (car x) (car y)) (equal? (cdr x) (cdr y)))))'],
  ['length', '(lambda (xs) (let loop ((xs xs) (n 0)) (if (null? xs) n (loop (cdr xs) (+ n 1)))))'],
  ['reverse', "(lambda (xs) (let loop ((xs xs) (ys '())) (if (null? xs) ys (loop (cdr xs) (cons (car xs) ys)))))"],
  ['append', '(lambda (xs ys) (if (null? xs) ys (cons (car xs) (append (cdr xs) ys))))'],
  ['map', "(lambda (f xs) (if (null? xs) '() (cons (f (car xs)) (map f (cdr xs)))))"],
  ['for-each', '(lambda (f xs) (if (null? xs) #f (begin (f (car xs)) (for-each f (cdr xs)))))'],
  ['list-tail', '(lambda (xs i) (if (= i 0) xs (list-tail (cdr xs) (- i 1))))'],
  ['list-ref', '(lambda (xs i) (car (list-tail xs i)))'],
  ['list?', '(lambda (xs) (or (null? xs) (and (pair? xs) (list? (cdr xs)))))'],
  ['positive?', '(lambda (x) (> x 0))'],
  ['negative?', '(lambda (x) (< x 0))'],
  ['even?', '(lambda (x) (= 0 (remainder x 2)))'],
  ['odd?', '(lambda (x) (not (even? x)))'],
  ['abs', '(lambda (x) (if (< x 0) (- x) x))'],
  ['gcd', '(lambda (x y) (if (= 0 y) (abs x) (gcd y (remainder x y))))'],
  ['expt', '(lambda (b n) (cond ((= n 0) 1) ((< n 0) (/ 1 (expt b (- n)))) ((even? n) (let ((x (expt b (quotient n 2)))) (* x x))) (else (* b (expt b (- n 1))))))'],
]);

for (const [suffix, test] of [['q', 'eq?'], ['v', 'eqv?'], ['ber', 'equal?']]) {
  const name = 'mem' + suffix;
  library.set(name, `(lambda (x xs) (cond ((null? xs) #f) ((${test} x (car xs)) xs) (else (${name} x (cdr xs)))))`);
  const assoc = suffix === 'ber' ? 'assoc' : 'ass' + suffix;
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
library.set('#apply', '(lambda (f xs) (apply f xs))');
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
