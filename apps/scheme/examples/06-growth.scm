(import (scheme base))
; Each escaping closure needs a header and a captured word. Retain only the final closure.
(define (remember n)
  (lambda () n))
(let loop ((n 4096) (latest (remember 0)))
  (if (zero? n) (latest) (loop (- n 1) (remember n))))
