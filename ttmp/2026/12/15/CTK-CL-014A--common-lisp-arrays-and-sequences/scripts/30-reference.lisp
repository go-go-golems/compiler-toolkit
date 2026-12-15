(declaim (optimize (safety 3)))
(assert (eq (sb-ext:with-timeout 5 :ok) :ok))
(load (third sb-ext:*posix-argv*))
(let ((view (make-array 4 :fill-pointer 2 :initial-contents '(1 2 3 4))))
  (assert (rt::equalp-with-case view #(1 2)))
  (format *error-output* "PROBE visible ~a capacity ~a ranked ~a~%"
          (length view) (array-total-size view) (array-dimensions #2a((1 2) (3 4)))))
(let ((tokens (mapcar #'cl-test::ctk-value
               (list #0a42 #2a((1 2) (3 4)) #3a(() ()) #*0101
                     (make-array 4 :fill-pointer 2 :initial-contents '(1 2 3 4))
                     (make-array 4 :fill-pointer 2 :element-type 'character :initial-contents "abcd")))))
  (assert (equal tokens '("#A[](42)" "#A[2,2](1,2,3,4)" "#A[2,0,0]()" "#*0101" "#(1,2)" "#S97.98")))
  (format *error-output* "WIRE ~{~a~^ ~}~%" tokens))
