;; Selected unmodified assertion sites and setup from Chibi Scheme.
;; https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm
;; Copyright (c) 2009-2021 Alex Shinn. See COPYING in this directory.

;; L47
(let ()
  (define x 28)
  (test 28 x))

;; L63
(test 145932 145932)

;; L65
(test #t #t)

;; L67
(test 7 (+ 3 4))

;; L68
(test 12 ((if #f + *) 3 4))

;; L70
(test 8 ((lambda (x) (+ x x)) 4))

;; L73
(define reverse-subtract
  (lambda (x y) (- y x)))
(test 3 (reverse-subtract 7 10))

;; L77
(define add4
  (let ((x 4))
    (lambda (y) (+ x y))))
(test 10 (add4 6))

;; L85
(test 1 (if (> 3 2)
    (- 3 2)
    (+ 3 2)))

;; L90
(let ()
  (define x 2)
  (test 3 (+ x 1)))

;; L140
(test 6 (let ((x 2) (y 3))
  (* x y)))

;; L143
(test 35 (let ((x 2) (y 3))
  (let ((x 7)
        (z (+ x y)))
    (* z x))))

;; L148
(test 70 (let ((x 2) (y 3))
  (let* ((x 7)
         (z (+ x y)))
    (* z x))))

;; L166
(test 5
    (letrec* ((p
               (lambda (x)
                 (+ 1 (q (- x 1)))))
              (q
               (lambda (y)
                 (if (zero? y)
                     0
                     (+ 1 (p (- y 1))))))
              (x (p 5))
              (y x))
             y))

;; L251
(let ()
  (define x 0)
  (set! x 5)
  (test 6 (+ x 1)))

;; L636
(define add3
  (lambda (x) (+ x 3)))
(test 6 (add3 3))

;; L640
(test 45 (let ((x 5))
  (define foo (lambda (y) (bar x y)))
  (define bar (lambda (a b) (+ (* a b) a)))
  (foo (+ x 3))))

;; L859
(test #t (zero? 0))

;; L862
(test #f (zero? 1))

;; L863
(test #f (zero? -1))

;; L905
(test 7 (+ 3 4))

;; L911
(test -1 (- 3 4))

;; L1073
(test #t #t)

;; L1074
(test #f #f)

;; L1077
(test #f (not #t))

;; L1078
(test #f (not 3))

;; L1080
(test #t (not #f))
