;; Observe the signaling environment, the unwind and the recovery clause.
(define-condition input-required (error)
  ((index :initarg :index :reader requested-index))
  (:report (lambda (c stream) (format stream "Index ~D" (requested-index c)))))
(defparameter *where* :outside)
(defparameter *events* nil)
(defun trial ()
  (handler-bind
      ((input-required
         (lambda (c)
           (push (list :handle *where* (requested-index c)) *events*)
           (invoke-restart 'supply 12))))
    (restart-case
        (let ((*where* :signaling))
          (unwind-protect (error 'input-required :index 3)
            (push (list :cleanup *where*) *events*)))
      (supply (x)
        :report "Supply the missing value"
        (push (list :resume *where* x) *events*)
        (values x (1+ x))))))
(let ((*print-pretty* nil))
  (let ((results (multiple-value-list (trial))))
    (assert (equal results '(12 13)))
    (assert (equal (reverse *events*) '((:handle :signaling 3) (:cleanup :signaling) (:resume :outside 12))))
    (format t "RECOVERY ~S ~S~%" results (reverse *events*)))
  (format t "MISSING ~S~%" (handler-case (throw (gensym) 1) (control-error () :recovered))))
