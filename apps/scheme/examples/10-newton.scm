(import (scheme base))
; Use Newton's method and stop when two successive approximations
; differ by less than 1e-9. Test the result within 1e-8.
(define (square-root x)
  (let improve ((guess 1.0))
    (let ((next (/ (+ guess (/ x guess)) 2)))
      (if (< (abs (- next guess)) 1e-9)
          next
          (improve next)))))
(< (abs (- (square-root 81) 9)) 1e-8)
