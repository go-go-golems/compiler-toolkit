;; The first list owns its head and shares the literal tail.
(defun main (n)
  (let* ((tail '(2 3))
         (xs (cons n tail))
         (ys (copy-list xs)))
    (values (first xs) (length xs)
            (eq tail (rest xs))
            (equal xs ys) (eq xs ys))))
