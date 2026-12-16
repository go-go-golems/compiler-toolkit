;; Private copy of 26-reference.lisp installed by 50-reference.mjs.
(in-package #:cl-user)
(let ((*standard-output* (make-broadcast-stream)))
  (load "check.lisp" :verbose nil :print nil))
(defvar *measure* (probe-file "measure"))
(defvar *gc-count* 0)
(push (lambda () (incf *gc-count*)) sb-ext:*after-gc-hooks*)
(assert (= internal-time-units-per-second 1000000))

(defun report-events ()
  (let ((*print-pretty* nil))
    (prin1-to-string
     (multiple-value-list
      (with-open-file (input "event-report/events.txt")
        (event-report:summarize input))))))

(let* ((cached (report-events)) (prior *gc-count*) (index 0) (marks nil))
  (format t "READY ~A ~A~%" (lisp-implementation-version) (asdf:asdf-version))
  (finish-output)
  (loop for op = (read-line *standard-input* nil nil) while op do
    (cond
      ((equal op "END") (write-line "END {}") (return))
      ((equal op "STATS")
       ;; Stack usage is a point sample in the protocol loop.
       (setf prior *gc-count*)
       (format t "STATS ~D ~D ~D ~D ~D ~D ~{~D~^ ~}~%"
               prior (sb-ext:get-bytes-consed) (sb-kernel:dynamic-usage)
               (sb-kernel::control-stack-usage)
               (if *measure* (get-internal-run-time) 0)
               (if *measure* sb-ext:*gc-run-time* 0)
               (reverse marks))
       (setf index 0 marks nil))
      (t
       (assert (member op '("REPORT" "PING") :test #'equal))
       (let ((answer (if (equal op "PING") cached (report-events))))
         (unless (= *gc-count* prior) (push index marks))
         (setf prior *gc-count*)
         (incf index)
         (write-line answer))))
    (finish-output))
  (finish-output))
