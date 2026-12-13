;; Read hash-verified upstream files, selecting only the named, reviewed DEFTEST bodies.
;; No upstream runner is loaded. An independent SBCL observation must match each
;; original test's own expected sequence before it becomes the CTK comparator.
(defpackage #:ctk-cl-ansi (:use #:cl))
(in-package #:ctk-cl-ansi)

(defun encode (value)
  (if (integerp value) value
      (- (1+ (position value '(a b c d e good bad))))))

(let* ((*read-eval* nil)
       (files (read))
       (names (read))
       (cases (make-hash-table)))
  (dolist (path files)
    (with-open-file (in path)
      (loop for form = (read in nil :eof) until (eq form :eof)
            when (and (consp form) (eq (first form) 'defun) (eq (second form) 'catch.11-fn))
              do (eval form)
            when (and (consp form) (eq (first form) 'deftest) (member (second form) names))
              do (assert (null (gethash (second form) cases)))
                 (setf (gethash (second form) cases) form))))
  (dolist (name names)
    (let ((definition (gethash name cases)))
      (assert definition () "Missing case ~s" name)
      (let ((observed (multiple-value-list (eval (third definition)))))
        (assert (equal observed (cdddr definition)) () "Upstream mismatch ~s" name)
        (format t "~(~a~)~{ ~d~}~%" name (mapcar #'encode observed))))))
