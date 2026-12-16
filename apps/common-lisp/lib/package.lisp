;; Public operators use their inherited COMMON-LISP names. Keep helpers and
;; parameters out of the package that an interactive user starts in.
(defpackage #:ctk.library (:use #:common-lisp))

;; A compiler diagnostic with a printable name and the ordinary warning
;; restart. A style warning does not by itself make compilation fail.
(define-condition ctk::unknown-declaration (simple-warning style-warning) ())
