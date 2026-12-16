;;;; Common instrumentation for CTK and SBCL. The ASDF methods record
;;;; component names, independent of either program's internal cache.
(in-package #:cl-user)
(defvar *ctk-clock* nil)
(defvar *ctk-actions* nil)
(defvar *ctk-started* nil)

(defun ctk-begin ()
  (push (if *ctk-clock* (get-internal-run-time) 0) *ctk-started*))

(defun ctk-end (kind component)
  (push (list kind (asdf:component-name component)
              (- (if *ctk-clock* (get-internal-run-time) 0) (pop *ctk-started*)))
        *ctk-actions*))

(defmethod asdf:perform :before ((op asdf:compile-op) (c asdf:cl-source-file)) (ctk-begin))
(defmethod asdf:perform :after ((op asdf:compile-op) (c asdf:cl-source-file)) (ctk-end "C" c))
(defmethod asdf:perform :before ((op asdf:load-op) (c asdf:cl-source-file)) (ctk-begin))
(defmethod asdf:perform :after ((op asdf:load-op) (c asdf:cl-source-file)) (ctk-end "L" c))

(defun ctk-actions ()
  (assert (null *ctk-started*))
  (prog1
      (with-output-to-string (s)
        (dolist (entry (reverse *ctk-actions*))
          (destructuring-bind (kind name ticks) entry
            (format s " ~A/~A/~D" kind name (round (* ticks 1000000) internal-time-units-per-second)))))
    (setf *ctk-actions* nil)))

(defun ctk-next ()
  (funcall (find-symbol "NEXT" "SAMPLE")))

(defun ctk-batch (n)
  (let ((next (find-symbol "NEXT" "SAMPLE"))
        (total 0))
    (dotimes (i n total) (incf total (funcall next)))))
