;; First load CL-004 in registration-only mode. It intentionally requires
;; literal source evidence to authorize ordinary cases. Generated forms have
;; a different proof below and a separate, explicit identity manifest.
(load (third sb-ext:*posix-argv*))
(in-package :cl-test)

(defvar *ctk-approved* (make-hash-table :test #'equal))
(defvar *ctk-entries* (make-hash-table :test #'equal))
(defvar *ctk-provenance* (make-hash-table :test #'equal))
(defvar *ctk-bundles* (make-hash-table :test #'equal))
(with-open-file (s (merge-pathnames "21-approved.txt" *load-pathname*))
  (loop for id = (read-line s nil) while id do
    (assert (not (gethash id *ctk-approved*)))
    (setf (gethash id *ctk-approved*) t)))
(assert (= (hash-table-count *ctk-approved*) 1279))
(dolist (entry (cdr rt::*entries*))
  (let ((id (princ-to-string (rt::name entry))))
    (when (gethash id *ctk-approved*)
      (assert (and (rt::pend entry) (not (gethash id *ctk-entries*))))
      (setf (gethash id *ctk-entries*) entry))))

(defun ctk-replay-producer (invocation location)
  (let* ((structure (eq (first invocation) 'defstruct-with-tests))
         (expansion (macroexpand-1 invocation))
         (setup (and structure (second (second (second (third expansion))))))
         (tests (if structure
                    (remove-if-not (lambda (x) (and (consp x) (eq (first x) 'deftest))) (cddr expansion))
                    (list expansion))))
    (assert tests)
    (when structure
      (assert (and (eq (first setup) 'defstruct) (equal (rest setup) (rest invocation)))))
    (dolist (test tests)
      (let* ((id (princ-to-string (second test)))
             (entry (gethash id *ctk-entries*)))
        (assert (and entry (not (gethash id *ctk-provenance*))) () "Unreviewed or duplicate ~a" id)
        ;; A reread creates fresh #: names. Compare printed, circle-aware
        ;; syntax, then ship this whole expansion in a single label scope.
        (assert (and (equal (ctk-print (third test)) (ctk-print (rt::form entry)))
                     (equal (cdddr test) (rt::vals entry))) () "Different form or values for ~a" id)
        (setf (gethash id *ctk-provenance*) location)))
    (setf (gethash location *ctk-bundles*)
          (ctk-print (cons setup (mapcar #'third tests))))))

(defun ctk-producers (path prefix)
  (let ((*read-eval* nil) (*readtable* (copy-readtable nil)))
    ;; Only one reviewed computed constant occurs among these inputs. No
    ;; general evaluation is needed to recover the declared integer bound.
    (set-dispatch-macro-character #\# #\.
      (lambda (s c n) (declare (ignore c n))
        (assert (equal (read s t nil t) '(ash 1 32)))
        (ash 1 32)))
    (with-open-file (s path)
      (loop for offset = (file-position s)
            for line = (read-line s nil) while line
            when (eql (search prefix line) 0) do
            (file-position s offset)
            (ctk-replay-producer (read s) (format nil "~a@~d" path offset))))))

(ctk-producers "structures/structures-02.lsp" "(defstruct-with-tests ")
(ctk-producers "structures/structures-03.lsp" "(def-macro-test ")
(assert (= (hash-table-count *ctk-provenance*) 1279))
(assert (= (hash-table-count *ctk-bundles*) 67))

;; No evaluation before the complete source-to-registration proof succeeds.
(with-open-file (in "expressions.ndjson")
  (with-open-file (out "generated.ndjson" :direction :output :if-exists :error)
    (dolist (entry (cdr rt::*entries*))
      (let* ((line (read-line in))
             (id (princ-to-string (rt::name entry)))
             (location (gethash id *ctk-provenance*)))
        (cond ((not location) (write-line line out))
              (t
               (write-string line out :end (1- (length line)))
               (dolist (value (list location (or (gethash location *ctk-bundles*) "")
                                    (sb-ext:with-timeout 5 (ctk-observe entry))))
                 (write-char #\, out) (ctk-string out value))
               (remhash location *ctk-bundles*)
               (write-line "]" out)))))))
(assert (zerop (hash-table-count *ctk-bundles*)))
(delete-file "expressions.ndjson")
(rename-file "generated.ndjson" "expressions.ndjson")
