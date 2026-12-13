(import (scheme base))
; The macro's + denotes addition. Its tmp and the caller's tmp are distinct.
(define-syntax add-one
  (syntax-rules ()
    ((_ operand) (let ((tmp 1)) (+ tmp operand)))))
(let ((tmp 41) (+ -)) (add-one tmp))
