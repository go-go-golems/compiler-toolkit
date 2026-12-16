;; SBCL receives the existing coverage loader, then the paths of the pinned source files.
(load (second sb-ext:*posix-argv*))
(in-package :cl-test)

(defun ctk-print (x)
  (let ((*print-circle* t) (*print-pretty* nil) (*print-level* nil) (*print-length* nil))
    (write-to-string x)))

;; Strings in the suite can contain arbitrary controls and newlines.
(defun ctk-string (out text)
  (write-char #\" out)
  (loop for c across text
        do (cond ((or (char= c #\") (char= c #\\))
                  (write-char #\\ out) (write-char c out))
                 ((< (char-code c) 32) (format out "\\u~4,'0X" (char-code c)))
                 (t (write-char c out))))
  (write-char #\" out))

;; The conjunction of literal name, chapter and registered expression is the
;; source evidence. Read safely even when a candidate refers to a reader macro.
(defun ctk-source (text start path entries matches literal)
  (let ((*read-eval* nil))
    (flet ((next ()
             (multiple-value-bind (value end) (read-from-string text t nil :start start)
               (setf start end)
               value)))
      (when (eq (next) 'deftest)
        (let* ((name (next)) (entry (gethash name entries)))
          (when entry
            (setf (gethash name literal) path)
            (loop for begin = start for form = (next)
                  if (keywordp form) do (next)
                  else do
                    (when (string= (ctk-print form) (ctk-print (rt::form entry)))
                      (setf (gethash name matches) (cons path (subseq text begin start))))
                    (return))))))))

(defun ctk-scan (file entries matches literal)
  (let ((text (with-open-file (in file :external-format :latin-1)
                (let ((data (make-string (file-length in))))
                  (read-sequence data in)
                  data))))
    (loop with at = 0
          for found = (search "(deftest" text :start2 at :test #'char-equal)
          while found do
            (setf at (1+ found))
            (when (loop for i downfrom (1- found) to 0
                        for c = (char text i)
                        when (char= c #\Newline) return t
                        unless (member c '(#\Space #\Tab #\Return)) return nil
                        finally (return t))
              (ignore-errors (ctk-source text at file entries matches literal))))))

(defun ctk-features (form)
  ;; Collect syntactic heads and literal representations only. Never expand
  ;; or evaluate a harness macro. A cyclic literal is visited at most once.
  (let ((seen (make-hash-table :test #'eq)) (tags (make-hash-table :test #'equal)))
    (labels ((note (tag) (setf (gethash tag tags) t))
             (walk (node)
               (cond
                 ((consp node)
                  (unless (gethash node seen)
                    (setf (gethash node seen) t)
                    (let ((head (car node)))
                      (when (symbolp head)
                        (cond ((eq (symbol-package head) (find-package :cl))
                               (note (symbol-name head)))
                              ((and (not (keywordp head)) (fboundp head))
                               (note "@helper")
                               (when (and (eq (symbol-package head) *package*) (ignore-errors (list-length (cdr node))))
                                 (note (format nil "@~a:~a:~d"
                                               (if (macro-function head) "macro" "call")
                                               (symbol-name head) (length (cdr node))))))))
                      (if (eq head 'quote)
                          (when (and (consp (cdr node)) (consp (second node))) (note "@list"))
                          (progn
                            (when (consp head) (walk head))
                            (loop for rest = (cdr node) then (cdr rest)
                                  while (and (consp rest) (not (gethash rest seen)))
                                  do (setf (gethash rest seen) t) (walk (car rest))))))))
                 ((stringp node) (note "@string"))
                 ((characterp node) (note "@char"))
                 ((arrayp node) (note "@array"))
                 ((and (numberp node) (not (integerp node))) (note "@number")))))
      (walk form))
    (format nil "~{~a~^ ~}" (sort (loop for k being the hash-keys of tags collect k) #'string<))))

(defun ctk-value (x)
  (cond ((consp x) (format nil "(~a,~a)" (ctk-value (car x)) (ctk-value (cdr x))))
        ((characterp x) (format nil "#C~d" (char-code x)))
        ((and (vectorp x) (null (array-element-type x))) (format nil "#N~d" (length x)))
        ((stringp x) (format nil "#S~{~d~^.~}" (map 'list #'char-code x)))
        ((or (integerp x) (symbolp x)) (prin1-to-string x))
        ((rationalp x) (format nil "~d/~d" (numerator x) (denominator x)))
        ((floatp x)
         ;; Canonical odd significand, preserving precision and the sign of zero.
         (multiple-value-bind (m e sign) (integer-decode-float x)
           (if (zerop m) (setf e 0)
             (loop while (evenp m) do (setf m (ash m -1)) (incf e)))
           (format nil "F~d:~d:~d:~d" (float-digits x) sign m e)))
        ((complexp x) (format nil "#C(~a,~a)" (ctk-value (realpart x)) (ctk-value (imagpart x))))
        ((bit-vector-p x) (format nil "#*~{~d~}" (coerce x 'list)))
        ((vectorp x) (format nil "#(~{~a~^,~})" (map 'list #'ctk-value x)))
        ((arrayp x)
         (format nil "#A[~{~d~^,~}](~{~a~^,~})"
                 (array-dimensions x)
                 (loop for i below (array-total-size x) collect (ctk-value (row-major-aref x i)))))
        (t (error "Unexpected oracle result ~s" x))))

(defun ctk-observe (entry)
  ;; Only specifically reviewed names enter this function.
  ;; Follow doit.lsp's working directory only while evaluating original
  ;; I/O cases. Keep registration, discovery and result files in the root.
  (let* ((*default-pathname-defaults*
           (if (equal (fifth sb-ext:*posix-argv*) "sandbox")
               (truename #P"sandbox/")
               *default-pathname-defaults*))
         (result (multiple-value-list (eval (rt::form entry)))))
    ;; The arrays chapter also returns nested collections of allocated arrays.
    ;; Use the upstream predicate throughout those packets. Retain prior checks
    ;; on every other chapter, including the simple vectors in place tests.
    (assert (and (= (length result) (length (rt::vals entry)))
                 (every (lambda (x y)
                          (if (or (member (fourth sb-ext:*posix-argv*) '("arrays" "review") :test #'equal)
                                  (and (simple-vector-p x) (simple-vector-p y)))
                              (rt::equalp-with-case x y)
                            (equal x y)))
                        result (rt::vals entry))) ()
            ;; A discrepancy still fails the archive comparison. Preserve
            ;; what actually ran so a review can distinguish disagreement
            ;; with the archive from disagreement with this implementation.
            "SBCL mismatch ~a~cobserved~{ ~a~}" (rt::name entry) #\Tab (mapcar #'ctk-value result))
    (format nil "checked~{ ~a~}" (mapcar #'ctk-value result))))

(let ((entries (make-hash-table :test #'eq)) (matches (make-hash-table :test #'eq))
      (literal (make-hash-table :test #'eq))
      (reviewed (make-hash-table :test #'equal)))
  (dolist (e (cdr rt::*entries*)) (setf (gethash (rt::name e) entries) e))
  (with-open-file (in "approved.txt")
    (loop for name = (read-line in nil nil) while name do (setf (gethash name reviewed) t)))
  (with-open-file (in "files.txt")
    (loop for path = (read-line in nil nil) while path do (ctk-scan path entries matches literal)))
  (with-open-file (out "expressions.ndjson" :direction :output :if-exists :error)
    (dolist (entry (cdr rt::*entries*))
      (let* ((name (rt::name entry)) (id (princ-to-string name)) (direct (gethash name matches))
             (body (rt::form entry)) (run (gethash id reviewed)))
        (when run (assert direct () "No verified source ~a" id))
        (write-char #\[ out)
        (loop for value in (list id (or (car direct) (gethash name literal) "")
                                 (or (cdr direct) "") (ctk-print body) (ctk-features body)
                                 (cond ((not run) "")
                                       ;; The reviewed array cohort hit a nonreturning
                                       ;; VECTOR-SUBSEQ* on a zero-length NIL array.
                                       ;; Bound each call by the time of a whole
                                       ;; registration-only job on the review host.
                                       ((member (fourth sb-ext:*posix-argv*) '("arrays" "review") :test #'equal)
                                        ;; A failed reference is never a checked packet. During
                                        ;; a review keep that identity visible and continue with
                                        ;; the remaining reviewed originals.
                                        (flet ((observe () (sb-ext:with-timeout 5 (ctk-observe entry))))
                                          (if (equal (fourth sb-ext:*posix-argv*) "review")
                                              (handler-case (observe)
                                                (error (c) (format nil "reference-error~{ ~a~}~c~a ~a"
                                                                   (mapcar #'ctk-value (rt::vals entry))
                                                                   #\Tab (type-of c) c)))
                                              (observe))))
                                       (t (ctk-observe entry))))
              for first = t then nil
              do (unless first (write-char #\, out)) (ctk-string out value))
        (write-line "]" out)))))
