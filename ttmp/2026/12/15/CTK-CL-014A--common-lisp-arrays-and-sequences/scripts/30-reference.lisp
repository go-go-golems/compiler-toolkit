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

;; The upstream macro computes a constant set of type specifiers at expansion
;; time. Check the complete literal used by the VM against this expansion.
(let* ((form (macroexpand-1 '(cl-test::do-special-integer-vectors (v #(1 0)) (values v))))
       (type-loop (third (third (third form))))
       (expression (second (second type-loop))))
  (assert (eq (first type-loop) 'dolist))
  (assert (eq (first expression) 'quote))
  (with-open-file (in (merge-pathnames "30-types.lisp" *load-truename*))
    (let ((*read-eval* nil))
      (assert (equal (second expression) (read in)))
      (assert (eq :eof (read in nil :eof)))))
  (format *error-output* "TYPES ~d equal to archive expansion~%" (length (second expression))))
