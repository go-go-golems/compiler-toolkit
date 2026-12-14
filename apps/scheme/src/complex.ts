// The two rectangular components retain their individual exactness. An
// exact zero on the imaginary axis has the ordinary real representation.
export const complexLibrary = new Map<string, string>([
  ['make-rectangular', `(lambda (a b)
    (if (and (exact? b) (= b 0)) a (%rect (cons a b))))`],
  ['make-polar', '(lambda (r t) (make-rectangular (* r (cos t)) (* r (sin t))))'],
  ['real-part', '(lambda (z) (if (%rect? z) (car (%rect-data z)) z))'],
  ['imag-part', '(lambda (z) (if (%rect? z) (cdr (%rect-data z)) 0))'],
  ['magnitude', `(lambda (z)
    (if (%rect? z) (%small-sqrt (inexact (+ (square (real-part z)) (square (imag-part z))))) (abs z)))`],
  ['angle', '(lambda (z) (atan (imag-part z) (real-part z)))'],
  ['%root', `(lambda (z)
    (let ((x (real-part z)) (y (imag-part z)))
      (cond ((not (%rect? z))
             (if (< x 0) (make-rectangular 0.0 (%small-sqrt (inexact (- x)))) (%small-sqrt (inexact x))))
            ((= y 0) (%root x))
            (else (let* ((r (magnitude z)) (a (%small-sqrt (/ (+ r (abs x)) 2.0)))
                         (b (/ (abs y) (* 2.0 a))) (i (if (< x 0) a b)))
                    (make-rectangular (if (< x 0) b a) (if (< y 0) (- i) i)))))))`],
]);

export function rectangularOp(op: string) {
  let body: string;
  switch (op) {
    case '=': body = '(and (= a c) (= b d))'; break;
    case '+': case '-': body = `(make-rectangular (${op} a c) (${op} b d))`; break;
    case '*': body = '(make-rectangular (- (* a c) (* b d)) (+ (* a d) (* b c)))'; break;
    case '/': body = `(let ((scale (+ (* c c) (* d d))))
      (make-rectangular (/ (+ (* a c) (* b d)) scale) (/ (- (* b c) (* a d)) scale)))`; break;
    default: return '(error "expected a real number")';
  }
  return `(let ((a (real-part x)) (b (imag-part x)) (c (real-part y)) (d (imag-part y))) ${body})`;
}
