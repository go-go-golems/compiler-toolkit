;; CTK checks the shared exclusive storage limit before allocating any buckets.
(handler-case
    (handler-bind ((storage-condition (lambda (c) (declare (ignore c)) (incf *signals*))))
      (make-hash-table :size array-dimension-limit))
  (storage-condition (c) (values (type-of c) *signals*)))
