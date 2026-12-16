(import (scheme base))

;; One allocation per discarded cycle. Only the original pair crosses
;; the next back edge, even when the original and discarded pairs match.
(define (discard n)
  (let ((pair (cons n #f)))
    (set-cdr! pair pair)
    (eq? pair (cdr pair))))

(let loop ((n 4096) (root (cons 4096 #f)))
  (if (= n 0)
      (and (not (cdr root)) (car root))
      (and (discard n) (loop (- n 1) root))))
