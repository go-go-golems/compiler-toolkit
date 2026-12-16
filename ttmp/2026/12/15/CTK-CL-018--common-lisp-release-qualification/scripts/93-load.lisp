(defparameter *prefix* 0)
(defparameter *body* 0)
(defparameter *cleanups* 0)
(defparameter *first-package* *package*)
(defparameter *first-table* *readtable*)
(defparameter *outer* nil)
(defparameter *inner* nil)

(defun request ()
  (setq *outer* nil *inner* nil)
  (let ((outcome (handler-case (load "/outer.lisp")
                   (file-error (c) (list :interrupted (namestring (file-error-pathname c)))))))
    (values outcome *prefix* *body* *cleanups* *outer* *inner*
            *load-pathname* *load-truename*
            (eq *package* *first-package*) (eq *readtable* *first-table*))))
