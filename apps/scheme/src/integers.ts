import { rectangularOp } from './complex.ts';
import { fractionOp } from './fractions.ts';

// Compile limb operations in the machine arithmetic scope. Magnitudes are
// little-endian lists with no leading zeroes. 2^15 is the largest power of
// two whose digit product plus carry fits a signed 32-bit immediate.
export const limbs = new Map<string, string>([
  ['%digits', `(lambda (n)
    (if (%big? n) (cdr (%big-data n))
        (let loop ((n n))
          (if (= n 0) '()
              (let ((r (remainder n 32768)))
                (cons (if (< r 0) (- r) r) (loop (quotient n 32768))))))))`],
  ['%negative', '(lambda (x) (if (%big? x) (car (%big-data x)) (< x 0)))'],
  ['%normalize', `(lambda (neg digits)
    (define (large) (%big (cons neg digits)))
    (let loop ((xs (reverse digits)) (n 0))
      (cond ((null? xs) n)
            ((or (> n 65535) (< n -65536)) (large))
            ((and (= n -65536) (> (car xs) 0)) (large))
            (else (loop (cdr xs) (+ (* n 32768) (if neg (- (car xs)) (car xs))))))))`],
  ['%digit', "(lambda (a tail) (if (and (= a 0) (null? tail)) '() (cons a tail)))"],
  ['%cmp', `(lambda (a b)
    (let loop ((a a) (b b) (r 0))
      (cond ((null? a) (if (null? b) r -1))
            ((null? b) 1)
            (else (loop (cdr a) (cdr b)
                     (cond ((< (car a) (car b)) -1) ((> (car a) (car b)) 1) (else r)))))))`],
  ['%plus', `(lambda (a b carry)
    (cond ((null? a) (if (= carry 0) b (%plus (list carry) b 0)))
          ((null? b) (if (= carry 0) a (%plus a (list carry) 0)))
          (else (let ((sum (+ (car a) (car b) carry)))
                  (cons (remainder sum 32768) (%plus (cdr a) (cdr b) (quotient sum 32768)))))))`],
  ['%minus', `(lambda (a b borrow)
    (cond ((and (null? b) (= borrow 0)) a)
          (else (let ((d (- (car a) (if (null? b) 0 (car b)) borrow)))
            (%digit (modulo d 32768) (%minus (cdr a) (if (null? b) b (cdr b)) (if (< d 0) 1 0)))))))`],
  ['%scale', `(lambda (a n carry)
    (if (null? a) (%digit carry '())
        (let ((p (+ (* (car a) n) carry)))
          (%digit (remainder p 32768) (%scale (cdr a) n (quotient p 32768))))))`],
  ['%product', `(lambda (a b)
    (if (or (null? a) (null? b)) '()
        (%plus (%scale a (car b) 0) (%digit 0 (%product a (cdr b))) 0)))`],
  // Long division visits the dividend from the most significant limb.
  // At each step the old remainder is below b, so the next digit fits.
  ['%divide', `(lambda (a b)
    (define (estimate r low high)
      (if (= (+ low 1) high) low
          (let ((m (quotient (+ low high) 2)))
            (if (> (%cmp (%scale b m 0) r) 0)
                (estimate r low m) (estimate r m high)))))
    (if (null? b) (error "division by zero"))
    (let loop ((xs (reverse a)) (q '()) (r '()))
      (if (null? xs) (cons q r)
          (let* ((u (%digit (car xs) r))
                 (d (if (null? (cdr b))
                        (quotient (+ (car xs) (* 32768 (if (null? r) 0 (car r)))) (car b))
                        (if (< (%cmp u b) 0) 0 (estimate u 0 32768)))))
            (loop (cdr xs) (%digit d q) (%minus u (%scale b d 0) 0))))))`],
  ['%sum', `(lambda (x y subtract)
    (let ((a (%digits x)) (b (%digits y)) (sa (%negative x)) (sb (not (eq? (%negative y) subtract))))
      (cond ((eq? sa sb) (%normalize sa (%plus a b 0)))
            ((< (%cmp a b) 0) (%normalize sb (%minus b a 0)))
            (else (%normalize sa (%minus a b 0))))))`],
  ['%times', `(lambda (x y)
    (%normalize (not (eq? (%negative x) (%negative y))) (%product (%digits x) (%digits y))))`],
  ['%divmod', `(lambda (x y want-q)
    (let ((qr (%divide (%digits x) (%digits y))))
      (if want-q (%normalize (not (eq? (%negative x) (%negative y))) (car qr))
          (%normalize (%negative x) (cdr qr)))))`],
  ['%real-int', `(lambda (x)
    (let ((negative (< x 0.0)))
      (define (digits n)
        (if (= n 0.0) '()
            (let ((q (truncate (/ n 32768.0))))
              (cons (%digit-int (- n (* q 32768.0))) (digits q)))))
      (%normalize negative (digits (if negative (- x) x)))))`],
  ['%big-real', `(lambda (x)
    (let loop ((xs (reverse (%digits x))) (acc 0.0))
      (if (null? xs) (if (%negative x) (- acc) acc)
          (loop (cdr xs) (+ (* 32768.0 acc) (car xs))))))`],
  ['%compare', `(lambda (x y)
    (let ((a (%negative x)) (b (%negative y)))
      (cond ((not (eq? a b)) (if a -1 1))
            (a (%cmp (%digits y) (%digits x)))
            (else (%cmp (%digits x) (%digits y))))))`],
]);

// Private machine operations reject non-numeric tags. Checked operations
// return #f on signed overflow so the caller can recompute with limbs.
export const wide = new Map<string, string>([
  ['number?', '(lambda (x) (or (%small-number? x) (%big? x) (%ratio? x) (%rect? x)))'],
  ['exact?', '(lambda (x) (or (%small-exact? x) (%big? x) (%ratio? x) (and (%rect? x) (exact? (real-part x)) (exact? (imag-part x)))))'],
  ['integer?', '(lambda (x) (or (%small-integer? x) (%big? x)))'],
  ['inexact?', '(lambda (x) (if (%rect? x) (not (exact? x)) (%small-inexact? x)))'],
  ['inexact', '(lambda (x) (cond ((%rect? x) (make-rectangular (inexact (real-part x)) (inexact (imag-part x)))) ((%big? x) (%big-real x)) ((%ratio? x) (%small-/ (inexact (%num x)) (inexact (%den x)))) (else (%small-inexact x))))'],
  ['zero?', '(lambda (x) (= x 0))'],
  ['eqv?', `(lambda (x y)
    (cond ((and (%rect? x) (%rect? y)) (and (eqv? (real-part x) (real-part y)) (eqv? (imag-part x) (imag-part y))))
          ((and (%big? x) (%big? y)) (%small-= (%compare x y) 0))
          ((and (%ratio? x) (%ratio? y)) (and (eqv? (%num x) (%num y)) (eqv? (%den x) (%den y))))
          (else (%small-eqv? x y))))`],
]);
for (const [op, ratio] of [
  ['floor', '(floor-quotient (%num x) (%den x))'],
  ['ceiling', '(- (floor-quotient (- (%num x)) (%den x)))'],
  ['truncate', '(quotient (%num x) (%den x))'], ['round', '(%round-ratio x)'],
]) wide.set(op, `(lambda (x) (cond ((%big? x) x) ((%ratio? x) ${ratio}) (else (%small-${op} x))))`);
wide.set('sqrt', '(lambda (x) (%root x))');
for (const op of ['+', '-', '*', 'quotient', 'remainder', 'modulo', '/', '<', '<=', '=', '>=', '>', 'min', 'max']) {
  const small = `(%small-${op} x y)`;
  const checked = ['+', '-', '*', 'quotient', '/'].includes(op);
  const slow = op === '+' || op === '-' ? `(%sum x y ${op === '-' ? '#t' : '#f'})` :
    op === '*' ? '(%times x y)' :
    op === 'quotient' || op === 'remainder' ? `(%divmod x y ${op === 'quotient' ? '#t' : '#f'})` :
    op === 'modulo' ? `(let ((r (remainder x y)))
      (if (or (= r 0) (eq? (%negative r) (%negative y))) r (+ r y)))` :
    op === '/' ? '(%fraction x y)' :
    op === 'min' || op === 'max' ? `(if (${op === 'min' ? '<' : '>'} x y) x y)` :
    `(%small-${op} (%compare x y) 0)`;
  const mixed = ['<', '<=', '=', '>=', '>'].includes(op)
    ? `(if (and (integer? x) (integer? y))
           (%small-${op} (%compare (if (inexact? x) (%real-int x) x) (if (inexact? y) (%real-int y) y)) 0)
           (%small-${op} (inexact x) (inexact y)))`
    : `(%small-${op} (inexact x) (inexact y))`;
  wide.set(op, `(lambda (x y)
    (cond ((and (%small-number? x) (%small-number? y)) ${checked ? `(or ${small} ${slow})` : small})
          ((or (%rect? x) (%rect? y)) ${rectangularOp(op)})
          ((or (inexact? x) (inexact? y)) ${mixed})
          ((or (%ratio? x) (%ratio? y)) ${fractionOp(op)})
          (else ${slow})))`);
}
