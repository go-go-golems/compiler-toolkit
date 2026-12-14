; The tail is delayed, so this cyclic definition is productive.
(define (integers-from n)
  (cons-stream n (integers-from (+ n 1))))
(define (index stream n)
  (if (= n 0)
      (car stream)
      (index (force (cdr stream)) (- n 1))))
(index (integers-from 1) 41)
