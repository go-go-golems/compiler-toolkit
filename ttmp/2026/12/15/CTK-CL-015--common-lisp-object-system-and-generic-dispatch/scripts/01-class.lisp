(in-package #:cl-user)
(format t "REFERENCE ~A ~A~%" (lisp-implementation-type) (lisp-implementation-version))
(let ((names nil))
  (do-external-symbols (name :cl) (when (find-class name nil) (push name names)))
  (dolist (name (sort names #'string<))
    (let ((cls (find-class name)))
      (format t "CLASS ~A ~A ~A ~A~%" name (class-name (class-of cls))
              (subtypep cls 'standard-object) (subtypep cls 'structure-object)))))
(defclass reading ()
  ((amount :initarg :amount :accessor amount)
   (unit :initform :ms :allocation :class :reader unit)))

(defclass corrected (reading)
  ((offset :initform 1 :accessor offset)))

(defgeneric measure (sample scale))

(defmethod measure ((sample reading) (scale number))
  (values (* (amount sample) scale) (unit sample)))

(defmethod measure ((sample corrected) (scale number))
  (multiple-value-bind (n u) (call-next-method)
    (values (+ n (offset sample)) u)))

(defmethod measure ((sample corrected) (scale (eql :raw)))
  (values (amount sample) :raw))

(defparameter *sample* (make-instance 'corrected :amount 8))

(format t "ORDINARY ~S~%" (multiple-value-list (measure *sample* 3)))
(format t "EQL ~S~%" (multiple-value-list (measure *sample* :raw)))
(defparameter *saved-class* (find-class 'corrected))
(setf (find-class 'corrected) nil)
(format t "DETACHED ~S ~S ~S~%" (eq *saved-class* (class-of *sample*))
        (class-name *saved-class*) (multiple-value-list (measure *sample* 3)))
(setf (find-class 'corrected) *saved-class*)
(defclass corrected (reading) ((offset :initform 4 :accessor offset) (tag :initform :new)))
(format t "REVISED ~S ~S ~S~%" (eq *saved-class* (find-class 'corrected))
        (slot-value *sample* 'tag) (multiple-value-list (measure *sample* 3)))
