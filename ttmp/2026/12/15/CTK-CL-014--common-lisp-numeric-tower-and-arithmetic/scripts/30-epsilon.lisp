; Specialize the ETYPECASE in auxiliary/ansi-aux.lsp EPSILON for our
; two-width representation. All selected APPROX= inputs are real floats.
(defun epsilon (x)
  (cond ((typep x 'single-float) single-float-epsilon)
        ((typep x 'double-float) double-float-epsilon)
        (t (error "Unexpected APPROX= argument"))))
