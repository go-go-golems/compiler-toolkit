(dolist (file '("package.lisp" "ops.lisp" "reader.lisp"))
  (load (compile-file file :print nil :verbose nil) :print nil :verbose nil))
(format t "SAMPLE ~D ~D~%" (sample:next) (sample:next))
