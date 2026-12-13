(import (scheme base))
; The inner + names subtraction. The outer + still names addition.
(+ 2 (let ((+ -)) (+ 45 5)))
