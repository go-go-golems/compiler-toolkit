(format t "Version ~A~%" (lisp-implementation-version))
(dolist (source '("(let ((x '(1 2))) (eval ``(0 ,,@x 3)))"
                  "(let ((x '((list 1) (list 2)))) (eval ``(0 ,@,@x 3)))"
                  "(let ((x '(list 1 2))) (eval ``(0 ,@,x 3)))"
                  "(let ((x '(1 2))) (eval ``#(0 ,,@x 3)))"
                  "(destructuring-bind (&whole w a &optional b &rest r) '(1 . 2) (list w a b r))"
                  "(destructuring-bind (&whole w a &rest (b . c)) '(1 2 . 3) (list w a b c))"
                  "(destructuring-bind (&whole w a &aux ((b . c) '(2 . 3))) '(1) (list w a b c))"
                  "(destructuring-bind (&whole (a b) x y) '(1 2) (list a b x y))"
                  "(destructuring-bind (&rest x) 'z x)"))
  (handler-case (format t "~A => ~S~%" source (eval (read-from-string source)))
    (error (e) (format t "~A => ~A~%" source e))))
