(load "asdf.lisp")
(asdf:initialize-source-registry
  `(:source-registry
    ,@(loop for dir in '("cl-alexandria/" "cl-ppcre/" "event-report/")
        collect (list :directory (truename dir)))
    :ignore-inherited-configuration))
(asdf:initialize-output-translations
  `(:output-translations (t ,(namestring (merge-pathnames "cache/" (truename "."))))
    :ignore-inherited-configuration))
;; Force this application so that an unchanged file timestamp cannot
;; affect the semantic reference result.
(asdf:load-system "event-report" :force t)
(let ((*print-pretty* nil))
  (format t "~&REPORT ~S~%"
          (multiple-value-list
           (with-open-file (input "event-report/events.txt")
             (event-report:summarize input)))))
