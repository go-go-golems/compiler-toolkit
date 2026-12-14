;; A dynamically scoped counter records each cleanup, including an escaping call.
(defparameter *cleanups* 0)

(defun descend (depth)
  (unwind-protect
      (if (= depth 0)
          (throw 'finished (values 20 22))
          (descend (1- depth)))
    (incf *cleanups*)))

(defun main (depth)
  (let ((x 10))
    (multiple-value-bind (left right absent)
        (catch 'finished (descend depth))
      (values (+ left right) absent x (incf x) *cleanups*))))
