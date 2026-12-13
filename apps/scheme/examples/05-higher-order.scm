(import (scheme base))
; Apply a captured step indirectly. Only the tail transfer to loop may replace its frame.
(define (adder delta)
  (lambda (x) (+ x delta)))
(define (repeat n f)
  (let loop ((i n) (sum 0))
    (if (zero? i) sum (loop (- i 1) (f sum)))))
(repeat 14 (adder 3))
