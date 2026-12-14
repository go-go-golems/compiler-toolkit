(import (scheme base))
; A message selects an operation whose arguments are supplied by the caller.
(define table (list (cons 'sum +) (cons 'product *)))
(define (invoke operation . args)
  (let ((entry (assq operation table)))
    (if entry (apply (cdr entry) args) (error "unknown operation"))))
(+ (invoke 'sum 2 3 4 5) (invoke 'product 2 2 7))
