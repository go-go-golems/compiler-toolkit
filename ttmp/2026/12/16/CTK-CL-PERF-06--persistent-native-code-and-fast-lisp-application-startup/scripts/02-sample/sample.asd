(asdf:defsystem "sample"
  :components ((:file "package")
               (:file "macro" :depends-on ("package"))
               (:file "helper" :depends-on ("package"))
               (:file "consumer" :depends-on ("macro" "helper"))
               (:file "independent" :depends-on ("package"))))
