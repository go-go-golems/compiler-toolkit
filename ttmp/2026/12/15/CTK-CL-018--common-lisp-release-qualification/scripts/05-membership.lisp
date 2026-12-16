;;; A separate comparison for the unresolved arithmetic-loop and condition
;;; observations. This driver executes only the authored forms below.
(format t "IMPLEMENTATION ~A ~A~%" (lisp-implementation-type) (lisp-implementation-version))
(format t "LOOP ~S~%"
        (list (loop for x from 1 to 5 do (progn) finally (return x))
              (loop for x from 1 below 5 do (progn) finally (return x))
              (loop for x from 10 downto 0 do (progn) finally (return x))
              (loop for x from 10 above 0 do (progn) finally (return x))))
(dolist (type '((or program-error type-error)
                (and simple-error type-error)
                (and type-error simple-condition)
                (and simple-condition type-error)))
  (handler-case
      (let ((c (make-condition type)))
        (format t "CONDITION ~S ~S ~S~%" type (type-of c) (typep c type)))
    (error (c) (format t "REJECTED ~S ~S~%" type (type-of c)))))
(format t "RANK-LIMIT ~D~%" array-rank-limit)
(let* ((rank (1- array-rank-limit))
       (text (concatenate 'string (format nil "#~DA" rank) (make-string rank :initial-element #\()
                          "x" (make-string rank :initial-element #\)))))
  (format t "RANK ~D~%" (array-rank (read-from-string text))))

(dolist (text '("#garbage" "#g" "#3gabsent:thing" "#gthing| and more|" "#<" "#)" "# "))
  (let ((*read-suppress* t))
    (handler-case
        (multiple-value-bind (result end) (read-from-string text)
          (format t "SUPPRESS ~S ~S ~D~%" text result end))
      (error (c) (format t "SUPPRESS ~S ~S~%" text (type-of c))))))
(let ((objects (read-from-string "(#9007199254740992=(a) #9007199254740993=(b) #09007199254740992# #9007199254740993#)")))
  (format t "LABELS ~S ~S ~S~%" (eq (first objects) (third objects))
          (eq (second objects) (fourth objects)) (eq (first objects) (second objects))))
