(in-package :cl-user)
(load (second sb-ext:*posix-argv*))
(multiple-value-bind (db diagnosis) (db-open)
  (assert (null diagnosis))
  (unwind-protect
       (progn
         (assert
          (= 1 (visit-rows db "select sqlite_version() as v, '水🙂' as s, null as n, '' as z"
                (lambda (row names)
                  (format t "outer ~S ~S~%" row names)
                  (assert (equalp row #("3.54.1" "水🙂" nil "")))
                  (assert (equalp names #("v" "s" "n" "z")))
                  (assert (= 0 (visit-rows db "select 42 as x"
                    (lambda (inner labels)
                      (format t "inner ~S ~S~%" inner labels)
                      (assert (equalp inner #("42")))
                      nil))))
                  t))))
         (assert (eq :caught
           (handler-case (visit-rows db "select 17" (lambda (r n) (declare (ignore r n)) (error "callback")))
             (error (c) (assert (string= "callback" (princ-to-string c))) :caught))))
         (assert (eq :denied
           (handler-case (visit-rows db "attach ':memory:' as other" #'identity)
             (error (c) (format t "rejected ~A~%" c) :denied))))
         (assert (= 0 (visit-rows db "select 1" (constantly nil)))))
    (db-close db)))
