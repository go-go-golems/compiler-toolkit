;; Mutation changes one fresh object. Comparisons return an absolute position.
(defun main (n)
  (let* ((s (make-string (+ n 2) :initial-element #\a))
         (copy (copy-seq s)))
    (setf (char s n) #\Z)
    (values (length s) (char-code (schar s n)) (string/= s copy)
            (string-equal s (string-downcase s)) (equal copy s))))
