;; A trusted test fixture. SBCL reads the same tree that CTK lowers.
(defparameter *scale* 0)
(defparameter *observed* -1)

(defparameter *inner*
  '(catch :done
         (unwind-protect
              (let ((*scale* (+ *scale* 100)))
                (if (= mode 0)
                    (values *scale* 8)
                    (if (= mode 3)
                        (throw :done (values))
                        (if (= mode 4)
                            (throw :done (values 0))
                            (throw :done (values *scale* 9))))))
           (setq *observed* *scale*)
           (if (= mode 2)
               (throw :outer (values 71 *scale*))
               (values 999 888)))))

;; This wire format only handles the symbols, keywords, small integers and
;; proper lists in this fixture. Quoted non-keyword symbols here are package-local
;; or inherited from CL, and no two visible symbols have the same name.
(defun emit-tree (form)
  (cond ((integerp form) (princ form))
        ((listp form)
         (write-char #\[)
         (loop for (x . rest) on form
               do (emit-tree x) (when rest (write-char #\,)))
         (write-char #\]))
        ((symbolp form)
         (prin1 (if (keywordp form)
                    (concatenate 'string ":" (symbol-name form))
                    (symbol-name form))))
        (t (error "Unexpected fixture data"))))

(dolist (inner (list *inner* `(multiple-value-prog1 ,*inner*
                                 (setq *observed* (- 0 *observed*)))))
  (let ((body `(catch :outer (let ((*scale* (+ base 10))) ,inner))))
    (emit-tree body)
    (terpri)
    (let ((fn (compile nil `(lambda (mode base) ,body))))
      (loop for base in '(0 3 41) do
        (dotimes (mode 5)
          (let* ((*scale* base)
                 (*observed* -1)
                 (results (multiple-value-list (funcall fn mode base))))
            (format t "~d ~d ~d ~d ~d ~d ~d~%"
                    mode base (length results)
                    (or (first results) 0) (or (second results) 0)
                    *observed* *scale*)))))))
