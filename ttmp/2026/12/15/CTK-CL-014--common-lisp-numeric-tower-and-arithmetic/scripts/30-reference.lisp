; Keep the previous recovery driver's safety policy when evaluating error forms.
(declaim (optimize (safety 3)))
(load (third sb-ext:*posix-argv*))
(dolist (x (list -0.0f0 1.5d0 least-positive-single-float least-positive-double-float))
  (multiple-value-bind (m e sign) (integer-decode-float x)
    (assert (= (abs x) (* m (expt 2 e))))
    (assert (= sign (float-sign x)))
    (format *error-output* "PRECISION ~A ~A ~A ~A~%" (float-digits x) sign m e)))
