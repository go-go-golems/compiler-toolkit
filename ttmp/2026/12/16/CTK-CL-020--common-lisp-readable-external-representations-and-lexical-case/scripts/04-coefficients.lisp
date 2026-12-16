;; FORMAT.E.26 inputs from the CL-020 ten-chapter selection.
;; Keep each actual decimal exponent and both coefficients from the RT report.
(with-standard-io-syntax
  (dolist (row '((2.1405364e-12 -11 2140536 2140537)
                 (7.3393574e-31 -30 7339357 7339358)))
    (destructuring-bind (x exponent printed expected) row
      (let* ((digits 7)
             (scale (expt 10 (- digits exponent)))
             (exact (rational x))
             (compact (rationalize x))
             (middle (/ (+ printed expected) 2)))
        (format t "FIELD ~s ~a ~d ~d~%" x (format nil "~,7,,0e" x)
                (round (* scale exact)) (round (* scale compact)))
        (format t "EXACT ~s COMPACT ~s~%" exact compact)
        (format t "DISTANCE ~s ~s~%" (- (* scale exact) middle)
                (- (* scale compact) middle))
        (assert (eql x (float compact x)))
        (assert (< (* scale exact) middle (* scale compact)))
        (assert (= printed (round (* scale exact))))
        (assert (= expected (round (* scale compact))))))))
