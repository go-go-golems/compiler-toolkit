(defparameter *stores* 0)
(defparameter *cleanups* 0)
(defparameter *signals* 0)
(defparameter *witness* nil)
(defparameter *scope* :top)

(defun pressure (n)
  (let ((*scope* :inside))
    (handler-bind ((storage-condition (lambda (c) (declare (ignore c)) (incf *signals*))))
      (unwind-protect
           (progn (incf *stores*) (aref (make-array n :initial-element n) 0))
        (setq *witness* (list *scope* (incf *cleanups*)))))))

(defun snapshot ()
  (values *scope* *stores* *signals* *witness*))
