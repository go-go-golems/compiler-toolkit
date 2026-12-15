; Restricted to the approved non-inline calls of the ANSI helper.
; The original form runs via EVAL in a null lexical environment.
(defmacro signals-error (form kind &key (name nil named))
  (let ((exit (gensym))
        (condition (gensym)))
    `(block ,exit
       (handler-bind
           ((warning (lambda (w) (muffle-warning w)))
            (,kind
             (lambda (,condition)
               (return-from ,exit
                 (and (typep ,condition ',kind)
                      ,(if (eq kind 'type-error)
                           `(not (typep (type-error-datum ,condition)
                                        (type-error-expected-type ,condition)))
                           t)
                      ,(if named `(eq (cell-error-name ,condition) ',name) t)
                      (stringp (princ-to-string ,condition))
                      t)))))
         (apply #'values nil (multiple-value-list (eval ',form)))))))
