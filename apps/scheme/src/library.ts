// Derived procedures are compiled as Scheme and resolved in the base scope.
// Expansion requests only definitions reachable from the source.
import { control } from './control.ts';
import { portLibrary } from './ports.ts';
import { complexLibrary } from './complex.ts';
import { fractions } from './fractions.ts';
import { limbs, wide } from './integers.ts';
import { stringLibrary } from './strings.ts';
export const library = new Map<string, string>([
  ...limbs,
  ...fractions,
  ...complexLibrary,
  ...portLibrary,
  ...control,
  ...stringLibrary,
  ['atan', '(case-lambda ((x) (%atan (inexact x))) ((y x) (%atan2 (inexact y) (inexact x))))'],
  ['log', '(case-lambda ((x) (%log (inexact x))) ((x b) (/ (%log (inexact x)) (%log (inexact b)))))'],
  ['equal?', `(lambda (x y)
    (or (eqv? x y)
        (and (string? x) (string? y) (%string=? x y))
        (and (pair? x) (pair? y) (equal? (car x) (car y)) (equal? (cdr x) (cdr y)))
        (and (vector? x) (vector? y) (= (vector-length x) (vector-length y))
             (let loop ((i (vector-length x)))
               (or (= i 0) (and (equal? (vector-ref x (- i 1)) (vector-ref y (- i 1)))
                                (loop (- i 1))))))
        (and (bytevector? x) (bytevector? y) (= (bytevector-length x) (bytevector-length y))
             (let loop ((i (bytevector-length x)))
               (or (= i 0) (and (= (bytevector-u8-ref x (- i 1)) (bytevector-u8-ref y (- i 1)))
                                (loop (- i 1))))))))`],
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
  ['complex?', '(lambda (x) (number? x))'],
  ['real?', '(lambda (x) (and (number? x) (not (%rect? x))))'],
  ['rational?', '(lambda (x) (and (real? x) (finite? x)))'],
  ['exact-integer?', '(lambda (x) (and (exact? x) (integer? x)))'],
  ['finite?', '(lambda (x) (if (%rect? x) (and (finite? (real-part x)) (finite? (imag-part x))) (or (exact? x) (< (abs x) +inf.0))))'],
  ['infinite?', '(lambda (x) (if (%rect? x) (or (infinite? (real-part x)) (infinite? (imag-part x))) (= (abs x) +inf.0)))'],
  ['nan?', '(lambda (x) (not (= x x)))'],
  ['truncate-quotient', '(lambda (x y) (quotient x y))'],
  ['truncate-remainder', '(lambda (x y) (remainder x y))'],
  ['floor-remainder', '(lambda (x y) (modulo x y))'],
  ['floor-quotient', `(lambda (x y)
    (let ((q (quotient x y)))
      (if (and (not (= 0 (remainder x y))) (not (eq? (< x 0) (< y 0)))) (- q 1) q)))`],
  ['floor/', '(lambda (x y) (values (floor-quotient x y) (modulo x y)))'],
  ['truncate/', '(lambda (x y) (values (quotient x y) (remainder x y)))'],
  ['gcd', `(lambda xs
    (define (step x y) (if (= y 0) (abs x) (step y (remainder x y))))
    (let loop ((n 0) (xs xs))
      (if (null? xs) n
          (let* ((x (car xs)) (g (step n x)))
            (loop (if (or (inexact? n) (inexact? x)) (inexact g) g) (cdr xs))))))`],
  ['lcm', `(lambda xs
    (let loop ((n 1) (xs xs))
      (if (null? xs) n
          (let* ((x (car xs)) (g (gcd n x)))
            (loop (if (= 0 g) g (abs (* (quotient n g) x))) (cdr xs))))))`],
  ['exact-integer-sqrt', `(lambda (x)
    (if (= x 0) (values 0 0)
        (let loop ((n (let bound ((xs (%digits x)) (guess 1))
                        (if (null? xs) guess (bound (cdr xs) (* 256 guess))))))
          (let ((q (quotient x n)))
            (if (>= q n) (values n (- x (* n n)))
                (loop (+ q (quotient (- n q) 2))))))))`],
  ['expt', `(lambda (b n)
    (cond ((not (integer? n)) (error "expected an integer exponent"))
          ((= n 0) (if (or (inexact? b) (inexact? n)) 1.0 1))
          ((< n 0) (/ 1 (expt b (- n))))
          ((even? n) (square (expt b (quotient n 2))))
          (else (* b (expt b (- n 1))))))`],
]);

for (const name of ['exp', 'cos', 'sin', 'tan', 'acos', 'asin'])
  library.set(name, `(lambda (x) (%${name} (inexact x)))`);

for (const [name, code] of wide) library.set('%wide-' + name, code);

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
library.set('string->number', `(lambda (text . radix)
  (%parse-number text (if (null? radix) 10 (car radix))))`);
export function numberPrinter(mayFloat: boolean) {
  return `(lambda (x . radix)
  (define digits '("0" "1" "2" "3" "4" "5" "6" "7" "8" "9" "a" "b" "c" "d" "e" "f"))
  (define base (if (null? radix) 10 (car radix)))
  (define (integer-text n)
    (let loop ((v n) (s ""))
      (let ((q (quotient v base))
            (next (string-append (list-ref digits (abs (remainder v base))) s)))
        (if (zero? q)
            (if (< n 0) (string-append "-" next) next)
            (loop q next)))))
  (define (format n)
    (cond ((%rect? n)
           (let ((i (imag-part n)))
             (string-append (format (real-part n))
               (if (or (< i 0) (infinite? i) (nan? i)) "" "+") (format i) "i")))
          ((%ratio? n) (string-append (integer-text (%num n)) "/" (integer-text (%den n))))
          ((inexact? n) ${mayFloat ? '(%real-text n)' : '(error "expected exact number")'})
          (else (integer-text n))))
  (if (memv base '(2 8 10 16)) (format x) (error "invalid radix")))`;
}
library.set('number->string', numberPrinter(true));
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

library.set('square', '(lambda (x) (* x x))');
library.set('values', `(lambda xs
  (if (and (pair? xs) (null? (cdr xs))) (car xs) (%multiple xs)))`);
library.set('call-with-values', `(lambda (producer consumer)
  (let ((result (producer)))
    (if (%multiple? result) (apply consumer (%multiple-data result)) (consumer result))))`);

// A promise contains a shared state cell. A delayed computation yields
// either a completed state or a link to another promise, followed in tail
// position. Recheck the state after calling a possibly reentrant thunk.
library.set('promise?', '(lambda (x) (%promise? x))');
library.set('make-promise', '(lambda (x) (if (promise? x) x (%promise (cons #t x))))');
library.set('#promise', '(lambda (thunk) (%promise (cons #f (lambda () (%promise (cons #t (thunk)))))))');
library.set('#delay-force', '(lambda (thunk) (%promise (cons #f thunk)))');
library.set('force', `(lambda (p)
  (let loop ((state (%promise-data p)))
    (cond ((eq? (car state) #t) (cdr state))
          ((eq? (car state) #f)
           (let ((next ((cdr state))))
             (if (eq? (car state) #f)
                 (begin (set-car! state 'link) (set-cdr! state (%promise-data next))))
             (loop state)))
          (else (loop (cdr state))))))`);

// Character codes and indexes in the 32-bit arena use machine operations.
// Calls through parameters still use their own lexical environments.
export const indexArithmetic = new Set([...stringLibrary.keys(), 'length', 'list-ref', 'list-tail', 'list-set!', 'make-list']);
const beforeContainers = new Set(library.keys());

// Both indexable containers use the same Scheme operations over distinct
// layouts. A list snapshot before writes handles either direction of overlap.
for (const type of ['vector', 'bytevector']) {
  const access = type === 'vector' ? type : 'bytevector-u8';
  library.set(type, `(lambda xs (list->${type} xs))`);
  library.set('make-' + type, `(lambda (n . maybe)
    (let ((v (%${type} n)) (fill (if (null? maybe) 0 (car maybe))))
      (let loop ((i 0))
        (if (= i n) v (begin (${access}-set! v i fill) (loop (+ i 1)))))))`);
  library.set('list->' + type, `(lambda (xs)
    (let ((v (%${type} (length xs))))
      (let loop ((i 0) (rest xs))
        (if (null? rest) v
            (begin (${access}-set! v i (car rest)) (loop (+ i 1) (cdr rest)))))))`);
  const start = '(if (null? range) 0 (car range))';
  const end = `(if (or (null? range) (null? (cdr range))) (${type}-length v) (cadr range))`;
  library.set(type + '->list', `(lambda (v . range)
    (let ((start ${start}))
      (let loop ((i ${end}) (xs '()))
        (if (= i start) xs (loop (- i 1) (cons (${access}-ref v (- i 1)) xs))))))`);
  library.set(type + '-copy', `(lambda (v . range) (list->${type} (apply ${type}->list v range)))`);
  library.set(type + '-copy!', `(lambda (out pos v . range)
    (let loop ((i pos) (xs (apply ${type}->list v range)))
      (if (null? xs) out
          (begin (${access}-set! out i (car xs)) (loop (+ i 1) (cdr xs))))))`);
  library.set(type + '-append', `(lambda vs (list->${type} (apply append (map ${type}->list vs))))`);
}
library.set('vector-fill!', `(lambda (v x . range)
  (let ((end (if (or (null? range) (null? (cdr range))) (vector-length v) (cadr range))))
    (let loop ((i (if (null? range) 0 (car range))))
      (if (= i end) v (begin (vector-set! v i x) (loop (+ i 1)))))))`);
library.set('vector-map', '(lambda (f . vs) (list->vector (apply map f (map vector->list vs))))');
library.set('vector-for-each', '(lambda (f . vs) (apply for-each f (map vector->list vs)))');

library.set('char-numeric?', '(lambda (c) (if (digit-value c) #t #f))');
for (const fold of [false, true]) {
  const code = (x: string) => fold ? `(char->integer (char-foldcase ${x}))` : `(char->integer ${x})`;
  for (const op of ['=', '<', '>', '<=', '>=']) {
    library.set('char' + (fold ? '-ci' : '') + op + '?', `(lambda (x y . rest)
      (let loop ((a x) (b y) (more rest))
        (and (${op} ${code('a')} ${code('b')})
             (or (null? more) (loop b (car more) (cdr more))))))`);
  }
}

for (const name of library.keys()) if (!beforeContainers.has(name)) indexArithmetic.add(name);
