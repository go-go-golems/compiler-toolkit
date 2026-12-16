(format t "~&SBCL ~A~%" (lisp-implementation-version))
(format t "~&DIRECTORY ~S ~S~%"
        (namestring (make-pathname :defaults #P"/a/b/file.txt" :directory '(:relative "more")))
        (namestring (make-pathname :defaults #P"/sample/" :directory '(:relative "inside")
                                   :name nil :type nil)))
(load "asdf.lisp")
(format t "~&ASDF ~A~%" (asdf:asdf-version))
(asdf:initialize-source-registry
  `(:source-registry
    ,@(loop for dir in '("cl-alexandria/" "cl-ppcre/" "trivial-gray-streams/" "flexi-streams/")
        collect (list :directory (truename dir)))
    :ignore-inherited-configuration))
(asdf:initialize-output-translations
  `(:output-translations (t ,(namestring (merge-pathnames "cache/" (truename "."))))
    :ignore-inherited-configuration))
(asdf:load-system :alexandria)
(format t "~&ALEXANDRIA ~S ~S ~S~%" (alexandria:iota 4 :start 3)
        (alexandria:flatten '(a (b (c d) e))) (alexandria:mean '(1 2 4)))
(asdf:test-system :alexandria)
(asdf:load-system :cl-ppcre)
(format t "~&CL-PPCRE ~S ~S ~S~%"
        (multiple-value-list (cl-ppcre:scan "(a+)(b)?" "xxaaab!"))
        (multiple-value-list (cl-ppcre:scan-to-strings "(a+)(b)?" "xxaaa!"))
        (let ((scan (cl-ppcre:create-scanner "(a+)(b)?")))
          (list (cl-ppcre:scan scan "a") (cl-ppcre:scan scan "bbaab") (cl-ppcre:scan scan "zzz"))))
(asdf:test-system :cl-ppcre)

;; Independently enumerate the same input forms consumed by upstream
;; PERL-TEST and SIMPLE-TESTS. Their progress indicators round counts.
(in-package :cl-ppcre-test)
(dolist (file '("perltestdata" "simple"))
  (let ((path (make-pathname :name file :type nil :version nil :defaults *this-file*)))
    (with-open-file (input path :element-type 'flex:octet)
      (let ((stream (flex:make-flexi-stream input :external-format '(:latin-1 :eol-style :lf))))
        (loop for form = (read stream nil) while form
              count t into total
              when (and (string= file "perltestdata") (member (first form) *tests-to-skip*))
                collect (first form) into skipped
              finally (format t "~&INPUT ~A forms ~D skipped ~S remaining ~D~%"
                              file total skipped (- total (length skipped))))))))
