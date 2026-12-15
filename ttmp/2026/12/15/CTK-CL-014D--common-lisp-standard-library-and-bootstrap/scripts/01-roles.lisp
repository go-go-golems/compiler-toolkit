;; Extract portable observations about the host's initial CL package.
;; A SETF function is only one way to implement a place. Count it separately.
(in-package #:cl-user)
(let ((*print-pretty* nil) (*print-case* :upcase))
  (format t "REFERENCE ~A ~A~%" (lisp-implementation-type) (lisp-implementation-version))
  (do-external-symbols (s :cl)
    (let ((macro (macro-function s)) (special (special-operator-p s)))
      (format t "ROLE ~A~{ ~A~}~%" (symbol-name s)
              (remove nil (list (and special :special)
                                (and macro :macro)
                                (and (not special) (not macro) (fboundp s) :function)
                                (and (boundp s) (if (constantp s) :constant :variable))
                                (and (find-class s nil) :class)
                                (and (fboundp (list 'setf s)) :setter)))))))
(defparameter *counter* 0)
(let ((f (compile nil '(lambda () (load-time-value (values (list (incf *counter*)) 99))))))
  (format t "COMPILE ~S~%" (list *counter* (eq (funcall f) (funcall f)) (multiple-value-list (funcall f)))))
(format t "DO ~S~%" (multiple-value-list (do ((a 1 b) (b 2 a) (n 1 (1- n))) ((zerop n) (values a b)))))
(format t "DO* ~S~%" (multiple-value-list (do* ((a 1 b) (b 2 a) (n 1 (1- n))) ((zerop n) (values a b)))))
(format t "LOOP ~S~%" (multiple-value-list
  (loop for x in '(3 4 5) for i from 0
        when (oddp x) collect (cons i x) into hits
        sum x into total finally (return (values hits total)))))
