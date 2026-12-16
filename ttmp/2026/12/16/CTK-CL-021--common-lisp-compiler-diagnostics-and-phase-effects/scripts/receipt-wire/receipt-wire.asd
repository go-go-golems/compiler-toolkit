(asdf:defsystem "receipt-wire"
  :description "Generate compact receipt records from a field layout"
  :serial t
  :components ((:file "package") (:file "schema") (:file "codec") (:file "report")))
