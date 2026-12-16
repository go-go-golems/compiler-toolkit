(setq *readtable* (copy-readtable))
(let ((outer-table *readtable*))
  (unwind-protect
       (load "/inner.lisp")
    (incf *cleanups*)
    (setq *outer* (list (namestring *load-pathname*) (namestring *load-truename*)
                        (eq *package* *first-package*) (eq *readtable* outer-table)
                        (eq *readtable* *first-table*)))))
