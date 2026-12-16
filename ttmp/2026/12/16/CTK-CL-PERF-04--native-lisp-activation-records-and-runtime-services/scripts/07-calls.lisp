(in-package :cl-user)

(defun tree-batch (n)
  (if (< n 2) n (+ (tree-batch (1- n)) (tree-batch (- n 2)))))

(defun descend-batch (n)
  (if (zerop n) 0 (+ n (descend-batch (1- n)))))

(defun recur-with (f n)
  (if (zerop n) 0 (+ n (funcall f f (1- n)))))

(defun indirect-batch (n) (recur-with #'recur-with n))

(defun totals (n)
  (if (zerop n) (values 0 0)
      (multiple-value-bind (count sum) (totals (1- n))
        (values (1+ count) (+ sum n)))))

(defun packet-batch (n)
  (multiple-value-bind (count result) (totals n)
    (+ count result)))

;; CAR and CONS both require services. The live callers must be published.
(defun allocate-batch (n)
  (if (zerop n) (car (cons 0 nil)) (+ n (allocate-batch (1- n)))))
