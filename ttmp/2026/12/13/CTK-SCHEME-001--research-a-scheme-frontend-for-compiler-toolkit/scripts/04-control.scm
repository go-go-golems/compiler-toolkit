;; This source is evaluated only by reference implementations.
(define (trace)
  (let ((log '()) (saved #f) (count 0))
    (define (push x) (set! log (cons x log)))
    (let ((v (dynamic-wind
              (lambda () (push 'before))
              (lambda ()
                (call-with-current-continuation
                 (lambda (k) (set! saved k) 0)))
              (lambda () (push 'after)))))
      (push v)
      (set! count (+ count 1))
      (if (< count 3) (saved count) (reverse log)))))

(define-syntax add-one
  (syntax-rules ()
    ((_ operand) (let ((tmp 1)) (+ tmp operand)))))

(write (trace))
(newline)
(write (let ((tmp 41) (+ -)) (add-one tmp)))
(newline)
(write (call-with-values (lambda () (values 5 2)) -))
(newline)
