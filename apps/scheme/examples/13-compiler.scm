(import (scheme base))
; Generate fresh labels, then splice two sequences at a conditional branch.
(define next
  (let ((counter 0))
    (lambda (base)
      (set! counter (+ 1 counter))
      (string->symbol (string-append (symbol->string base) (number->string counter))))))
(define (branch left right)
  (let* ((alt (next 'else)) (done (next 'done)))
    `((branch ,alt) ,@left (goto ,done) ,alt ,@right ,done)))
(equal? (branch '((load 1)) '((load 2)))
        '((branch else1) (load 1) (goto done2) else1 (load 2) done2))
