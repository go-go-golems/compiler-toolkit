(in-package #:sample)
(defun next ()
  (advance (car (load-time-value (list 40) nil))))
