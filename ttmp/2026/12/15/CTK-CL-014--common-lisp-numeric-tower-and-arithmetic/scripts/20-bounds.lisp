;; Independent bounds for the two largest single-precision discrepancies.
;; Use exactly twice the precision of binary64 in series termination. The
;; assertions at the end require that both bounds round to the same number.
(defparameter *unit* (/ (ash 1 (* 2 (float-digits 1d0)))))

(defun series (kind x)
  ;; All four series have decreasing term magnitudes for 0 < x < 1.
  ;; ATANH tails are bounded by a geometric sum. For an alternating
  ;; series the absolute remainder is at most the first omitted term.
  (assert (< 0 x 1))
  (let ((term (if (eq kind 'negative-exp) 1 x)) (sum 0) (j 0))
    (loop
      (when (< (abs term) *unit*)
        (let ((bound (if (eq kind 'atanh) (/ term (- 1 (* x x))) (abs term))))
          (return (values (* *unit* (floor (- sum bound) *unit*))
                          (* *unit* (ceiling (+ sum bound) *unit*))))))
      (incf sum term)
      (setf term
        (* term (ecase kind
                  (atanh (* x x (/ (+ j 1) (+ j 3))))
                  (atan (- (* x x (/ (+ j 1) (+ j 3)))))
                  (negative-exp (/ (- x) (+ j 1)))
                  (sin (/ (- (* x x)) (* (+ j 2) (+ j 3)))))))
      (incf j (if (eq kind 'negative-exp) 1 2)))))

(defun emit (label low high)
  (assert (<= 0 low high))
  (dolist (prototype '(1f0 1d0))
    (let ((x (float low prototype)))
      (assert (= x (float high prototype)))
      (multiple-value-bind (n e) (integer-decode-float x)
        (format t "~a ~d ~d ~d~%" label (float-digits prototype) n e)))))

;; log(1+3i/4) = A+iB, log(2+i/2) = C+iD
;; Re(log(1-3i/4)/log(2+i/2)) = (A*C - B*D)/(C*C + D*D)
;; Im((1+3i/4)^(-1/4+3i/4)) = exp(-(A+3B)/4) sin((3A-B)/4)
(multiple-value-bind (a0 a1) (series 'atanh 9/41)
  (multiple-value-bind (b0 b1) (series 'atan 3/4)
    (multiple-value-bind (c0 c1) (series 'atanh 13/21)
      (multiple-value-bind (d0 d1) (series 'atan 1/4)
        (emit 'log (/ (- (* a0 c0) (* b1 d1)) (+ (* c1 c1) (* d1 d1)))
                   (/ (- (* a1 c1) (* b0 d0)) (+ (* c0 c0) (* d0 d0))))))
    (emit 'expt
      (* (series 'negative-exp (/ (+ a1 (* 3 b1)) 4)) (series 'sin (/ (- (* 3 a0) b1) 4)))
      (* (nth-value 1 (series 'negative-exp (/ (+ a0 (* 3 b0)) 4)))
         (nth-value 1 (series 'sin (/ (- (* 3 a1) b0) 4)))))))
