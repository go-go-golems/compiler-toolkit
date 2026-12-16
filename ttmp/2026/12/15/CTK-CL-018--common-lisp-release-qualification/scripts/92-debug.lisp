(defparameter *scope* :top)
(defparameter *order* nil)
(defparameter *cleanups* 0)

(defun risky (x)
  (let ((y (1+ x)) (*scope* :inner))
    (unwind-protect
         (handler-bind ((error (lambda (c) (declare (ignore c)) (push :noticed *order*))))
           (error "fault ~D" y))
      (incf *cleanups*)
      (push (list :cleanup *scope*) *order*))))

(defun observe-risk (x)
  (handler-bind ((error (lambda (c) (declare (ignore c)) (push :outer-handler *order*))))
    (risky x)))

(defun checked (x)
  (setq *order* nil)
  (let ((*scope* :outer))
    (restart-case (observe-risk x)
      (supply () :report "First" :wrong)
      (supply (v) :report "Second" (values v *scope* (reverse *order*) *cleanups*))
      (abort () (values :aborted *scope* (reverse *order*) *cleanups*)))))

(defun unhandled (x)
  (setq *order* nil)
  (observe-risk x))

(defun snapshot ()
  (values *scope* (reverse *order*) *cleanups*))
