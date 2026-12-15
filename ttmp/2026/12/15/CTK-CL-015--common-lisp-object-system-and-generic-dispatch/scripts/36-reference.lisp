;; CL-004 proves and executes authorized originals. Independently verify all
;; expansions from the two CPL producers before observing their test forms.
(load (third sb-ext:*posix-argv*))
(in-package :cl-test)

(defparameter *ctk-cpls* (make-hash-table :test #'eq))
(let ((path "types-and-classes/class-precedence-lists.lsp")
      (*read-eval* nil))
  (with-open-file (in path)
    ;; The only reader-evaluated constant is in the setup definition.
    ;; Only inspect top-level producer sites at the pinned column.
    (loop for offset = (file-position in)
          for line = (read-line in nil) while line
          when (or (eql (search "(def-cpl-test " line) 0)
                   (eql (search "(def-cond-cpl-test " line) 0)) do
          (file-position in offset)
          (let* ((call (read in))
                 (form (if (eq (first call) 'def-cond-cpl-test) (macroexpand-1 call) call))
                 (test (macroexpand-1 form))
                 (id (second test))
                 (entry (rt::get-entry id)))
            (assert (and (eq (first form) 'def-cpl-test) (eq (first test) 'deftest)
                         (not (gethash id *ctk-cpls*)) (rt::pend entry)
                         (equal (third test) (rt::form entry))
                         (equal (cdddr test) (rt::vals entry))) () "~a" id)
            (setf (gethash id *ctk-cpls*) (format nil "~a@~d" path offset))))))
(assert (= (hash-table-count *ctk-cpls*) 71))
;; The sole OPEN is :DIRECTION :PROBE of the supplied sandbox fixture.
(assert (equal (fifth sb-ext:*posix-argv*) "sandbox"))
(with-open-file (in "expressions.ndjson")
  (with-open-file (out "cpl.ndjson" :direction :output :if-exists :error)
    (dolist (entry (cdr rt::*entries*))
      (let* ((line (read-line in)) (site (gethash (rt::name entry) *ctk-cpls*)))
        (if site
            (progn
              (write-string line out :end (1- (length line)))
              (dolist (value (list site (sb-ext:with-timeout 5 (ctk-observe entry))))
                (write-char #\, out)
                (ctk-string out value))
              (write-line "]" out))
            (write-line line out))))))
(delete-file "expressions.ndjson")
(rename-file "cpl.ndjson" "expressions.ndjson")
