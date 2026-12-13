(import (scheme base))
; Zero is true, including when the selected procedure has a sibling of another arity.
(let* ((choose (if 0 (lambda (x) (* x x)) (lambda () 4)))
       (square (choose 9)))
  (>= square 81))
