;; Small installation probe. Run before selecting counter names.
(let ((stack (find-symbol "CONTROL-STACK-USAGE" "SB-KERNEL")))
  (format t "~&SBCL ~A stack ~S usage ~S dynamic ~D bytes ~D hooks ~D~%"
          (lisp-implementation-version) stack (and stack (fboundp stack) (funcall stack))
          (sb-kernel:dynamic-usage) (sb-ext:get-bytes-consed) (length sb-ext:*after-gc-hooks*)))
