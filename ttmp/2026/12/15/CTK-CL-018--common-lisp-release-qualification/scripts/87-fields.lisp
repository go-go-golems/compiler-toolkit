(progn
  (dolist (example '(("~2f" 1) ("~3@f" 1) ("~2f" 1.1)
                     ("~0f" 0.01) ("~0,0f" 0.01) ("~3f" 9.9999)
                     ("~5e" 1.0) ("~6e" 1.0) ("~7e" 1.0) ("~e" 1.0)
                     ("~1f" 1) ("~0f" 1) ("~2,0f" 1)))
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
