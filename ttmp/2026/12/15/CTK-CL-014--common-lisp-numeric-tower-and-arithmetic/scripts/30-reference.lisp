; Keep the previous recovery driver's safety policy when evaluating error forms.
(declaim (optimize (safety 3)))
;; Preserve the process's other arithmetic traps. The archive expects the
;; underflow condition for EXP and EXPT below the representable range.
(let ((initial (getf (sb-int:get-floating-point-modes) :traps)))
  (sb-int:set-floating-point-modes :traps (adjoin :underflow initial))
  (let ((actual (getf (sb-int:get-floating-point-modes) :traps)))
    (assert (member :underflow actual))
    (format *error-output* "TRAPS ~a -> ~a~%" initial actual)))
(load (third sb-ext:*posix-argv*))

;; The same examples check the VM wire in 30-numbers.mjs.
(let ((tokens (mapcar #'cl-test::ctk-value
               (list -0.0f0 1.5d0 least-positive-single-float least-positive-double-float
                     1/3 #c(-1/2 7) #(1 -0.0d0)))))
  (assert (equal tokens '("F24:-1:0:0" "F53:1:3:-1" "F24:1:1:-149" "F53:1:1:-1074"
                          "1/3" "#C(-1/2,7)" "#(1,F53:-1:0:0)")))
  (format *error-output* "WIRE ~{~a~^ ~}~%" tokens))
