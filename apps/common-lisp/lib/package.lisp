;; Public operators use their inherited COMMON-LISP names. Keep helpers and
;; parameters out of the package that an interactive user starts in.
(defpackage #:ctk.library (:use #:common-lisp))
