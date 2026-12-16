(load "asdf.lisp")
(asdf:initialize-source-registry
  `(:source-registry (:directory ,(truename "receipt-wire/")) :ignore-inherited-configuration))
(asdf:initialize-output-translations
  `(:output-translations (t ,(namestring (merge-pathnames "cache/" (truename "."))))
    :ignore-inherited-configuration))
(let ((asdf:*compile-file-failure-behaviour* :error))
  (asdf:load-system "receipt-wire" :force t))
(let ((*print-pretty* nil))
  (format t "~&PACKET ~s~%HISTORY ~s~%" (receipt-wire:summary) (receipt-wire:history)))
