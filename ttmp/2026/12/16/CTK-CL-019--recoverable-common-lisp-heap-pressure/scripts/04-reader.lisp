(defun read-protected (literal)
  (let ((input (make-string-input-stream literal)))
    (handler-case
        (progn (stamp :begin) (read input))
      (reader-error (c) (type-of c))
      (storage-condition (c) (type-of c)))))
