;;; Numeric and AFFINE-NORM are the original CL-016 case. Keep this explicit
;;; call as an interprocedural control beside the equivalent in-body expression.
(in-package :cl-user)

(defun affine-norm (x y) (+ (* x x) (* y y)))
(defun numeric-batch (n)
  (let ((total 0))
    (dotimes (i n total)
      (incf total (affine-norm i (- n i))))))

(defun inline-batch (n)
  (let ((total 0))
    (dotimes (i n total)
      (let ((j (- n i)))
        (incf total (+ (* i i) (* j j)))))))

(defun triangular-batch (n)
  (do ((i 0 (1+ i)) (s 0 (+ s i))) ((>= i n) s)))

(defun simplex-batch (n)
  (let ((s 0))
    (dotimes (i n s)
      (dotimes (j i)
        (incf s j)))))

;;; Walk an integer line of slope 3/5 and sum the destination addresses.
;;; The error recurrence advances y exactly when the remainder crosses five.
(defun raster-batch (n)
  (let ((y 0) (r 0) (s 0))
    (dotimes (x n s)
      (incf s (+ x (* y n)))
      (incf r 3)
      (when (>= r 5) (decf r 5) (incf y)))))

;;; A late guard miss for all positive n. The exact result fits in a fixnum.
(defun promote-batch (n)
  (let* ((start (- 4611686018427387903 (1- n))) (value start))
    (dotimes (i n (- value start)) (setq value (1+ value)))))

;;; A visible place update is never eligible for whole-loop replay.
(defun store-batch (n)
  (let ((cell (list 0)))
    (dotimes (i n (car cell)) (incf (car cell) i))))
