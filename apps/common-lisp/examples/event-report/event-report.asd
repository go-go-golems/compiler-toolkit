(asdf:defsystem "event-report"
  :description "Per-service counts and latency summaries for request logs."
  :depends-on ("alexandria" "cl-ppcre")
  :components ((:file "package")
               (:file "rules" :depends-on ("package"))
               (:file "parser" :depends-on ("rules"))
               (:file "summary" :depends-on ("parser"))))
