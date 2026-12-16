(progn
  (dolist (example '(("~2f" 1) ("~3@f" 1) ("~2f" 1.1)
                     ("~0f" 0.01) ("~0,0f" 0.01) ("~3f" 9.9999)
                     ("~5e" 1.0) ("~6e" 1.0) ("~7e" 1.0) ("~e" 1.0)
                     ("~1f" 1) ("~0f" 1) ("~2,0f" 1)
                     ("~6e" 9.91) ("~5e" 9.9999) ("~6e" 9.9999) ("~7e" 9.9999)
                     ("~7e" -9.9999) ("~6,1e" 9.9999)
                     ("~6e" 9.9999e9) ("~7e" 9.9999e9) ("~7e" 9.9999e-10)
                     ("~6,1,1,1,'*e" 9.9999e9) ("~6,,1,1,'*e" 9.9999e9)
                     ("~5,,,0e" 9.9999) ("~6,,,0e" 9.9999) ("~6,1,,0e" 9.9999)
                     ("~6,,,-1e" 9.9999) ("~7,,,-1e" 9.9999) ("~7,2,,-1e" 9.9999)
                     ("~7,,,2e" 9.9999) ("~7,2,,2e" 9.9999)))
    (destructuring-bind (control x) example
      (format t "FIELD ~s ~s ~s~%" control x (format nil control x))))
  (dolist (x (list least-positive-single-float least-positive-normalized-single-float
                   least-positive-double-float least-positive-normalized-double-float))
    (dolist (offset '(0 1/4))
      (let ((stage :log))
        (handler-case
            (let* ((l (log x))
                   (e (progn (setq stage :add) (+ l offset)))
                   (v (progn (setq stage :exp) (exp e)))
                   (s (progn (setq stage :digits) (format nil "~e" v)))
                   (r (progn (setq stage :rationalize) (rationalize v))))
              (format t "SMALL ~s ~s ~s ~s ~s~%" (type-of x) (float-precision x)
                      offset s (= (float r v) v)))
          (error (condition)
            (format t "FAULT ~s ~s ~s ~s ~s~%" (type-of x) (float-precision x)
                    offset stage (type-of condition))))))))

;; Fixed arguments from the original FORMAT.E.26 discrepancy.
(multiple-value-bind (significand power sign) (integer-decode-float 9.54256e-40)
  (format t "READER ~d ~d~%" (* sign significand) power))
(dolist (sample `((4.207796375563765d-35 15 -34) (6.902395e-32 7 -31)
                  (3.6635884e-22 7 -21)
                  (5.547327490690205d-85 15 -84) (1.528565e-27 6 -26) (1.0536985e-9 7 -8)
                  (6.615864e-20 7 -19) (1.6802824e-17 7 -16) (,(scale-float 680980.0 -149) 6 -39)
                  (1.6930574e-28 7 -27) (3.4565324e-28 7 -27)))
  (destructuring-bind (x places exponent) sample
    (let* ((q (rational x)) (near (rationalize x))
           (control (format nil "~~,~d,,0e" places))
           (*read-default-float-format* (type-of x)))
      (multiple-value-bind (significand power sign) (integer-decode-float x)
        (format t "COEFFICIENT ~d ~d ~d ~d ~d ~d ~d ~d ~s ~a~%"
                places exponent (* sign significand) power
                (numerator q) (denominator q) (numerator near) (denominator near)
                (= x (float near x)) (format nil control x))))))
