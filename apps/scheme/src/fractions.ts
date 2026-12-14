// A rational has a positive denominator, coprime parts and no integer
// representation of its own. This makes exact equality structural.
export const fractions = new Map<string, string>([
  ['%fraction', `(lambda (n d)
    (cond ((= d 0) (error "division by zero"))
          ((< d 0) (%fraction (- n) (- d)))
          ((= d 1) n)
          (else (let ((g (gcd n d)))
                  (if (= g d) (quotient n d)
                      (%ratio (cons (quotient n g) (quotient d g))))))))`],
  ['%num', '(lambda (x) (if (%ratio? x) (car (%ratio-data x)) x))'],
  ['%den', '(lambda (x) (if (%ratio? x) (cdr (%ratio-data x)) 1))'],
  ['exact', `(lambda (x)
    (cond ((exact? x) x)
          ((%rect? x) (make-rectangular (exact (real-part x)) (exact (imag-part x))))
          ((not (finite? x)) (error "expected a finite number"))
          (else (let loop ((n x) (d 1))
                  (if (integer? n) (%fraction (%real-int n) d)
                      (loop (* n 2.0) (* d 2)))))))`],
  ['numerator', '(lambda (x) (if (inexact? x) (inexact (%num (exact x))) (%num x)))'],
  ['denominator', '(lambda (x) (if (inexact? x) (inexact (%den (exact x))) (%den x)))'],
  ['rationalize', `(lambda (x epsilon)
    (define (simplest lo hi)
      (cond ((< hi 0) (- (simplest (- hi) (- lo))))
            ((<= lo 0) 0)
            (else (let ((a (floor lo)) (b (floor hi)))
              (cond ((= lo a) a) ((< a b) (+ a 1))
                    (else (+ a (/ (simplest (/ (- hi a)) (/ (- lo a)))))))))))
    (let* ((n (exact x)) (e (abs (exact epsilon))) (y (simplest (- n e) (+ n e))))
      (if (or (inexact? x) (inexact? epsilon)) (inexact y) y)))`],
  ['%round-ratio', `(lambda (x)
    (let* ((n (%num x)) (d (%den x)) (q (floor-quotient n d)) (r (* 2 (modulo n d))))
      (if (or (< r d) (and (= r d) (even? q))) q (+ q 1))))`],
]);

export function fractionOp(op: string) {
  const n = '(%num x)', d = '(%den x)', m = '(%num y)', e = '(%den y)';
  const a = `(* ${n} ${e})`, b = `(* ${m} ${d})`;
  switch (op) {
    case '+': case '-': return `(%fraction (${op} ${a} ${b}) (* ${d} ${e}))`;
    case '*': return `(%fraction (* ${n} ${m}) (* ${d} ${e}))`;
    case '/': return `(%fraction ${a} ${b})`;
    case 'min': case 'max': return `(if (${op === 'min' ? '<' : '>'} ${a} ${b}) x y)`;
    case 'quotient': case 'modulo': case 'remainder': return '(error "expected integers")';
    default: return `(${op} ${a} ${b})`;
  }
}
