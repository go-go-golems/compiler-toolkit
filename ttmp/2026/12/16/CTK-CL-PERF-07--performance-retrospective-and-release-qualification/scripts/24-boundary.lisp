(in-package :cl-user)

(defun descend-batch (n)
  (if (zerop n) 0 (+ n (descend-batch (1- n)))))

(defun inspect-batch (n)
  (if (zerop n) (car '(0)) (+ n (inspect-batch (1- n)))))

(defun fetch-batch (n)
  (if (zerop n) (car (nth 0 '((0)))) (+ n (fetch-batch (1- n)))))

(defun allocate-batch (n)
  (if (zerop n) (car (cons 0 nil)) (+ n (allocate-batch (1- n)))))
