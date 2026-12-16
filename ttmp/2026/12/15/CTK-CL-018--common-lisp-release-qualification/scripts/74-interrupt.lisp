;; Loaded only after the original RT package and test definitions.
(in-package :cl-test)

(defun call-with-copy-seq-limit (run notify)
  ;; CL-014A's registration-only request took five seconds. The local
  ;; ordered job stalled for minutes on the empty NIL vector alone.
  ;; Require two sightings spaced by the full registration interval.
  (let* ((seen nil)
         (period 5)
         (timer (sb-ext:make-timer
                 (lambda ()
                   (when (and rt::*in-test* (eq rt:*test* 'copy-seq.19))
                     (if seen
                         (progn (funcall notify rt:*test*) (rt:continue-testing))
                         (setf seen t))))
                 :thread sb-thread:*current-thread*)))
    (unwind-protect
         (progn
           (sb-ext:schedule-timer timer period :repeat-interval period)
           (funcall run))
      (sb-ext:unschedule-timer timer))))
