(defmacro with-counter ((name initial) &body body)
  (let ((storage (gensym "COUNT")))
    `(let ((,storage ,initial))
       (flet ((,name (&optional (step 1)) (incf ,storage step)))
         ,@body))))

(defun factory (start)
  (with-counter (advance start) #'advance))

(defparameter *counter* (factory 10))
(values (funcall *counter*) (funcall *counter* 5))
