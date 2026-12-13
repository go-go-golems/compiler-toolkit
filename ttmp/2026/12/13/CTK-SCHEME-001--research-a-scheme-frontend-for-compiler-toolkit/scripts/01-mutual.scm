(define (left n a b)
  (if (= n 0)
      (+ a b)
      (right (- n 1) b (+ a 1))))

(define (right n a b)
  (if (= n 0)
      (- b a)
      (left (- n 1) b (+ a 2))))

(define (answer n)
  (+ 100 (left n 5 2)))
