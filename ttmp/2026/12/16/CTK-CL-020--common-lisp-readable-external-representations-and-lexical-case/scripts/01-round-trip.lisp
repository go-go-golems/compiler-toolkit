;;; Use the same pathname from an isolated CTK file provider or the SBCL process directory.
(defun write-value (object name &rest options)
  (with-open-file (out name :direction :output :if-exists :supersede :if-does-not-exist :create)
    (apply #'write object :stream out :readably t options)))

(defun read-value (name)
  (with-open-file (in name)
    (let ((first (read in)))
      (assert (eq :end (read in nil :end)))
      first)))

(defun disk (x &rest options)
  (apply #'write-value x "probe.sexp" options)
  (read-value "probe.sexp"))

(defun char-trial ()
  (let ((object (list #\Space 123)))
    (write-value object "layout.sexp" :pretty t :right-margin 2)
    (format t "LAYOUT ~D ~D~%" (char-code (car object))
            (char-code (car (read-value "layout.sexp")))))
  (dolist (c '(#\ß #\é #\İ #\µ #\ſ #\ς))
    (let ((name (string c)))
      (format t "CASE ~A ~A ~A ~A ~A ~A~%" c (char-upcase c) (string-upcase name)
              (symbol-name (read-from-string name))
              (format nil "~:@(~A~)" c)
              (if (both-case-p c) :both :neutral))))
  (format t "CASE-BLOCK ~S STRING-CAPITALIZE ~S UPCASE ~S~%"
          (format nil "~:(~A foo-bar~) ~@(word~) ~:@(ß~)" "élève")
          (string-capitalize "élève foo-bar") (char-upcase #\ß))
  (format t "COLLISION ~A~%" (eq (read-from-string "ß") (read-from-string "SS"))))

(defun base-trial ()
  ;; Include tokens which are numbers only at high radices and tokens that look like floats.
  (let ((items (list 0 -1 16 255 12345678912345678901234567890 -19/255
                     (intern "FACE") (intern "1E2") (intern "2.0") (intern "SS") (intern "Z")
                     1.25f0 1.0d-7 0.5d0 1.0f8)))
    (dolist (radix '(nil t))
      (let ((bad nil))
        (loop for base from 2 to 36
              do (let ((*read-base* base))
                   (handler-case
                       (let ((copy (disk items :base base :radix radix)))
                         (unless (equal items copy) (push (list base copy) bad)))
                     (error () (push (list base :error) bad)))))
        (format t "RADIX ~A matched errors ~S~%" radix (nreverse bad))))
    (format t "UNPAIRED 16-to-10 ~S~%" (disk 16 :base 16 :radix nil))))

(defun float-trial ()
  (let ((items (list 0.0f0 -0.0f0 0.0d0 -0.0d0 1.25f0 1.25d0
                     1.0f-3 1.0d-3 1.0d7 1.0f7 1.23456789d100
                     least-positive-single-float least-positive-double-float
                     most-positive-single-float most-positive-double-float)))
    (dolist (type '(single-float double-float))
      (let ((*read-default-float-format* type))
        (handler-case
            (let ((copy (disk items)))
              (format t "FLOAT ~A ~A signs ~A~%" type (equal items copy)
                      (equal (mapcar #'float-sign items) (mapcar #'float-sign copy))))
          (error () (format t "FLOAT ~A error~%" type)))))
    (let ((*read-default-float-format* 'double-float))
      (write-value 1.0d0 "default.sexp"))
    (format t "UNPAIRED DOUBLE-to-SINGLE ~S~%" (type-of (read-value "default.sexp")))))

(defun token-trial ()
  (let ((package (make-package "CASE-PORT" :use nil))
        (*readtable* (copy-readtable nil)))
    (unwind-protect
         (dolist (mode '(:upcase :downcase :invert :preserve))
           (setf (readtable-case *readtable*) mode)
           (dolist (readable '(nil t))
             (let ((bad nil))
               (dolist (name '("A" "a" "MiX" "AA" "SS" "ß" "é" "A.b" "123" "2.0" ""))
                 (let* ((x (intern name package))
                        (output (write-to-string x :escape t :readably readable)))
                   (handler-case
                       (unless (eq x (read-from-string output)) (push name bad))
                     (error () (push name bad)))))
               (format t "TOKEN ~A ~A bad ~S~%" mode readable (nreverse bad)))))
      (delete-package package))))

(defun graph-trial ()
  (let* ((cell (list #\Space #\Newline #\| #\\ #\) #\😀))
         (before (list cell cell)))
    (dolist (pretty '(t nil))
      (let ((copy (disk before :pretty pretty :right-margin 2)))
        (format t "GRAPH ~A same ~A shared ~A~%"
                pretty (equal before copy) (eq (first copy) (second copy)))))))

(defun path-trial ()
  (dolist (name '("aß" "aſ" "Aİ" "aé" "MiXß" "file"))
    (let* ((path (make-pathname :name name :case :local))
           (common (pathname-name path :case :common))
           (copy (make-pathname :name common :case :common))
           (local (pathname-name copy :case :local)))
      (format t "PATH local ~S common ~S restored ~S equal ~A~%"
              name common local (string= name local)))))

(with-standard-io-syntax
  (path-trial)
  (char-trial)
  (token-trial)
  (graph-trial)
  (base-trial)
  (float-trial))
