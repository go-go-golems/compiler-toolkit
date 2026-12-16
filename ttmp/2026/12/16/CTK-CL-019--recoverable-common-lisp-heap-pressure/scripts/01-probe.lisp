(defparameter *prepared-storage* (make-condition 'storage-condition))

(defun control (prepared)
  (handler-case
      (handler-bind ((storage-condition (lambda (c) (stamp (type-of c)))))
        (if prepared
            (error *prepared-storage*)
            (make-hash-table :size array-dimension-limit)))
    (error () :unrelated)
    (serious-condition (caught)
      (values (type-of caught) (eq caught *prepared-storage*)))))
