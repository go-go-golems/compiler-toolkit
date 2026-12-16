;; Register with the original drivers. Neither the cases nor RT's
;; comparisons are rewritten for the reference implementation.
(format t "~&IMPLEMENTATION ~a ~a~%" (lisp-implementation-type) (lisp-implementation-version))
(load "gclload1.lsp")
(in-package :cl-test)
(load "gclload2.lsp")
(mapc #'rt:rem-test '(load-pathname.1 load-truename.1))
(setf *default-pathname-defaults* (truename #P"sandbox/"))

(let ((cases '(format.f.5 format.f.8
               format.f.45 formatter.f.45 format.f.45b formatter.f.45b
               format.f.46 formatter.f.46 format.f.46b formatter.f.46b
               format.f.47 formatter.f.47 format.e.5 format.e.6))
      (pending (rt:pending-tests))
      (passed nil))
  (dolist (name cases)
    (assert (member name pending))
    (format t "~&REFERENCE-START ~a~%" (symbol-name name))
    (let ((result (rt:do-test name)))
      (assert (or (null result) (eq result name)))
      (when result (push name passed))
      (format t "~&REFERENCE ~a ~a~%" (symbol-name name) (if result "pass" "fail"))))
  ;; Include a wider-field positive control for generated and ordinary output.
  (assert (and (member 'format.f.45b passed) (member 'formatter.f.45b passed)))
  (format t "~&REFERENCE-END ~d ~d~%" (length passed) (length cases)))
