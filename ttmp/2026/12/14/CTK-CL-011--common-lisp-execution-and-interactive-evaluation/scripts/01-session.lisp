;; One program, successive top-level forms. Run with sbcl --script.
(defun make-counter (n) (lambda (&optional (step 1)) (incf n step)))
(defparameter *old* (make-counter 10))
(print (funcall *old*))
(sb-ext:gc :full t)
(defun make-counter (n) (lambda (&optional (step 1)) (decf n step)))
(print (multiple-value-list (values (funcall *old* 5) (funcall (make-counter 10) 5))))
(defparameter *observed* nil)
(defparameter *x* 1)
(print (multiple-value-list
 (catch 'out
    (let ((*x* 2))
      (unwind-protect (throw 'out (values *x* 9))
        (setq *observed* *x*))))))
(print (list *x* *observed*))
(print (catch 'b (catch 'a (unwind-protect (throw 'a 1) (throw 'b 2)))))
(terpri)
