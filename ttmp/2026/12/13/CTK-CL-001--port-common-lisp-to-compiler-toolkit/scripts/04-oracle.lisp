;; Semantic fixtures for subsequent CTK milestones. These run in SBCL only.
(defpackage #:ctk-cl-oracle (:use #:cl))
(in-package #:ctk-cl-oracle)
(defun observe (name expected result)
  (assert (equal expected result))
  (format t "~a ~s~%" name result))

(let ((a (intern "ALPHA")) (b (make-symbol "ALPHA")))
  (observe "identity" '(t nil) (list (eq a (intern "ALPHA")) (eq a b))))

(observe "two spaces" '(41 42)
         (let ((f 41))
           (flet ((f (x) (+ x 1)))
             (list f (f f)))))

(let ((x 0))
  (let ((inc (lambda () (incf x))) (get-x (lambda () x)))
    (observe "shared cell" '(0 1 1)
             (list (funcall get-x) (funcall inc) (funcall get-x)))))

(observe "single-value use" '(nil 7)
         (list (values) (values 7 8)))
(observe "argument splice" '(1 2 3)
         (multiple-value-call #'list (values 1 2) (values) (values 3)))
(observe "exact arithmetic" '(1/3 -3 2 3)
         (multiple-value-call #'list (/ 1 3) (floor -7 3) (values (+ 1 2))))

(define-condition short-input (condition) ())
(defparameter *width* 0)
(let ((log nil))
  (let ((result
          (handler-bind ((short-input
                           (lambda (c)
                             (declare (ignore c))
                             (push (list :handler *width*) log)
                             (invoke-restart 'supply 42))))
            (let ((*width* 10))
              (restart-case
                  (unwind-protect
                       (let ((*width* 20)) (signal 'short-input))
                    (push (list :cleanup *width*) log))
                (supply (value)
                  (push (list :restart *width*) log)
                  value))))))
    (observe "recovery" '(42 ((:handler 20) (:cleanup 10) (:restart 10)))
             (list result (nreverse log)))))

(defgeneric identify (x))
(defmethod identify ((x integer)) :integer)
(defmethod identify ((x (eql 7))) :seven)
(observe "eql dispatch" '(:integer :seven :integer)
         (mapcar #'identify '(8 7 8)))

(let ((i 0) (vec (vector 3 7)))
  (incf (aref vec (prog1 i (incf i))))
  (observe "single place evaluation" '(1 4 7)
           (list i (aref vec 0) (aref vec 1))))
