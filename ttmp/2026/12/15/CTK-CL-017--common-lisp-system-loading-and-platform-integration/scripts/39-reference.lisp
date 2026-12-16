;; CL-004 verifies and observes only directly registered DEFTEST bodies.
;; Follow CL-015/36-reference for the macro-generated tests. Keep each
;; producer's file offset and its independent result next to the registry row.
(declaim (optimize (safety 3)))
(assert (equal (fifth sb-ext:*posix-argv*) "sandbox"))
;; No host editor is reachable, even if the reference accepts extra
;; arguments. The only ED client is the original arity test.
(assert (equal "/" (namestring (user-homedir-pathname))))
(let ((sb-ext:*ed-functions* (list (lambda (request)
                                     (error "Unexpected editor request ~S" request)))))
  (load (third sb-ext:*posix-argv*)))
(in-package :cl-test)

(defparameter *ctk-environment* (make-hash-table :test #'eq))
(let ((path "environment/environment-functions.lsp")
      (*read-eval* nil))
  (with-open-file (in path)
    (loop for offset = (file-position in)
          for call = (read in nil nil) while call
          when (eq (first call) 'def-env-tests) do
            (let ((expansion (macroexpand-1 call)))
              (assert (eq 'progn (first expansion)))
              (dolist (test (rest expansion))
                (let* ((name (second test)) (entry (rt::get-entry name)))
                  (assert (and (eq (first test) 'deftest)
                               (not (gethash name *ctk-environment*))
                               (rt::pend entry)
                               (equal (third test) (rt::form entry))
                               (equal (cdddr test) (rt::vals entry))) () "~a" name)
                  (setf (gethash name *ctk-environment*) (format nil "~a@~d" path offset))))))))
(assert (= 18 (hash-table-count *ctk-environment*)))
(with-open-file (in "expressions.ndjson")
  (with-open-file (out "environment.ndjson" :direction :output :if-exists :error)
    (dolist (entry (cdr rt::*entries*))
      (let ((line (read-line in)) (site (gethash (rt::name entry) *ctk-environment*)))
        (if site
            (progn
              (write-string line out :end (1- (length line)))
              (dolist (value (list site (ctk-observe entry)))
                (write-char #\, out)
                (ctk-string out value))
              (write-line "]" out))
            (write-line line out))))))
(delete-file "expressions.ndjson")
(rename-file "environment.ndjson" "expressions.ndjson")
