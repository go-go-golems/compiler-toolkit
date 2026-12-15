;; Register using the CL-004 source scanner with no authorized bodies.
;; The object chapter has two generators and two reader-dependent tests.
;; Prove *all* identities before observing any body, in registration order.
(load (third sb-ext:*posix-argv*))
(in-package :cl-test)

(defvar *ctk-objects* (make-hash-table :test #'eq))
(defvar *ctk-sites* (make-hash-table :test #'eq))

(with-open-file (approved (merge-pathnames "31-approved.txt" *load-pathname*))
  (with-open-file (members "inventory.tsv")
    (loop with prefix = (format nil "objects/load.lsp~cpending~c" #\Tab #\Tab)
          for entry in (cdr rt::*entries*)
          for row = (read-line members)
          when (eql (search prefix row) 0) do
            (let ((name (rt::name entry)))
              (assert (and (rt::pend entry)
                           (string= (read-line approved) (princ-to-string name))
                           (not (gethash name *ctk-objects*))))
              (setf (gethash name *ctk-objects*) entry))))
  (assert (null (read-line approved nil))))
(assert (= (hash-table-count *ctk-objects*) 805))

;; ctk-scan requires a literal DEFTEST, a literal matching name, reader
;; evaluation disabled, and identical printed syntax for the registered body.
(let ((matches (make-hash-table :test #'eq))
      (literal (make-hash-table :test #'eq)))
  (with-open-file (in "files.txt")
    (loop for file = (read-line in nil) while file
          when (eql (search "objects/" file) 0)
            do (ctk-scan file *ctk-objects* matches literal)))
  (assert (= (hash-table-count matches) 780))
  (maphash (lambda (name source) (setf (gethash name *ctk-sites*) (car source))) matches))

(defun ctk-verify-extra (test label &optional fresh)
  (destructuring-bind (op name form &rest vals) test
    (let ((entry (gethash name *ctk-objects*)))
      (assert (and (eq op 'deftest) entry (not (gethash name *ctk-sites*))))
      ;; Exactly one read-time (gensym) occurs in each of the two error
      ;; forms. Require a single uninterned symbol at the same tree position.
      (when fresh
        (let ((old nil))
          (labels ((walk (x)
                     (cond ((consp x) (walk (car x)) (walk (cdr x)))
                           ((and (symbolp x) (null (symbol-package x)))
                            (assert (not old)) (setf old x)))))
            (walk (rt::form entry)))
          (assert old)
          (setf form (subst old fresh form))))
      (assert (and (equal form (rt::form entry)) (equal vals (rt::vals entry))) () "~a" name)
      (setf (gethash name *ctk-sites*) label))))

(let ((*read-eval* nil)
      (*my-classes* (make-hash-table))
      (*defclass-slot-readers* nil) (*defclass-slot-writers* nil) (*defclass-slot-accessors* nil))
  (with-open-file (in "objects/defclass.lsp")
    (loop for call = (read in nil) while call do
      (assert (member (first call) '(defclass-with-tests generate-slot-tests)))
      (let ((expansion (macroexpand-1 call)))
        (assert (eq (first expansion) 'progn))
        (dolist (part (rest expansion))
          (when (eq (first part) 'deftest)
            (ctk-verify-extra part (format nil "objects/defclass.lsp#~a" (first call)))))))))
(assert (= (hash-table-count *ctk-sites*) 803))

(let ((*read-eval* nil) (*readtable* (copy-readtable nil)) fresh)
  (set-dispatch-macro-character #\# #\.
    (lambda (in char n)
      (declare (ignore char))
      (assert (and (not n) (not fresh) (equal (read in t nil t) '(gensym))))
      (setf fresh (gensym))))
  (with-open-file (in "objects/defclass-errors.lsp")
    (loop for test = (read in nil) while test do
      (when fresh
        (assert (member (second test) '(defclass.error.12 defclass.error.13)))
        (ctk-verify-extra test "objects/defclass-errors.lsp#GENSYM" fresh)
        (setf fresh nil)))))
(assert (= (hash-table-count *ctk-sites*) 805))

;; Keep both the expected packet and any independent disagreement. The
;; timeout is the same per-case bound used by CL-004's review mode.
(with-open-file (in "expressions.ndjson")
  (with-open-file (out "observed.ndjson" :direction :output :if-exists :error)
    (dolist (entry (cdr rt::*entries*))
      (let* ((line (read-line in))
             (site (gethash (rt::name entry) *ctk-sites*)))
        (cond
          ((not site) (write-line line out))
          (t
           (write-string line out :end (1- (length line)))
           (let ((observed (cl:handler-case (sb-ext:with-timeout 5 (ctk-observe entry))
                             (error (c) (format nil "~a ~a" (type-of c) c)))))
             (dolist (value (list site (format nil "~{~a~^ ~}" (mapcar #'ctk-value (rt::vals entry))) observed))
               (write-char #\, out) (ctk-string out value)))
           (write-line "]" out)))))))
(delete-file "expressions.ndjson")
(rename-file "observed.ndjson" "expressions.ndjson")
