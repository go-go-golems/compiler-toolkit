(defmacro raster-width (text fallback)
  (handler-case (parse-integer text)
    (parse-error (reason)
      (if (string= text "default") fallback (error reason)))))

(defparameter *jobs* 0)
(defparameter *releases* 0)

(defun row-offsets (rows width)
  (let ((total 0))
    (dotimes (i rows total)
      (incf total (* i width)))))

(defun read-configuration ()
  (with-standard-io-syntax
    (let* ((settings (list #\Space (raster-width "default" 123)))
           (margin (1- (length (write-to-string settings))))
           (text (write-to-string settings :pretty t :readably t :right-margin margin))
           (*read-eval* nil))
      (multiple-value-bind (copy end) (read-from-string text)
        (assert (and (equal copy settings)
                     (= end (length text))
                     (find #\Newline text)))
        (values (first copy) (second copy))))))

(defun raster (rows requested)
  (multiple-value-bind (separator width) (read-configuration)
    (let ((misses 0) (scratch nil))
      (unwind-protect
           (progn
             (handler-case (setf scratch (make-array requested))
               (storage-condition () (incf misses)))
             (let ((total (row-offsets rows width)))
               (handler-case (setf scratch (make-array requested))
                 (storage-condition () (incf misses)))
               (values total misses (incf *jobs*) (char-code separator)
                       (if scratch (length scratch) :fallback))))
        (incf *releases*)))))

(defparameter *submitted* #'raster)
(defun counts () (values *jobs* *releases*))
(defun submitted (rows requested) (funcall *submitted* rows requested))
