;; Run with sbcl --noinform --disable-debugger --script 01-names.lisp.
;; Extract the externally visible names as data, without implementation functions.
(let (names)
  (do-external-symbols (symbol (find-package "COMMON-LISP"))
    (push (symbol-name symbol) names))
  (format t "~{~A~%~}" (sort names #'string<)))
