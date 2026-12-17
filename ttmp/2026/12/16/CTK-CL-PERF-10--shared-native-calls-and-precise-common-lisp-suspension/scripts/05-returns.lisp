(in-package :cl-user)

(defun descend-batch (n)
  (if (zerop n) 0 (+ n (descend-batch (1- n)))))

(defun inspect-batch (n)
  (if (zerop n) (car '(0)) (+ n (inspect-batch (1- n)))))

(defun fetch-batch (n)
  (if (zerop n) (car (nth 0 '((0)))) (+ n (fetch-batch (1- n)))))

(defun allocate-batch (n)
  (if (zerop n) (car (cons 0 nil)) (+ n (allocate-batch (1- n)))))

;; The first four definitions are PERF-07's controlled source, included
;; here because each paired worker compiles one artifact per rotation.
;; This call must use both results of a separately linked definition.
(defun terminal-packet (x)
  (values (car x) 0))

(defun peer-batch (n)
  (if (zerop n)
      (multiple-value-bind (a b) (terminal-packet '(0)) (+ a b))
      (+ n (peer-batch (1- n)))))

;; Obtain the captured function once, before the recursive calls.
(defun offset-reader (k)
  (lambda (x) (+ (car x) k)))

(defparameter *offset-reader* (offset-reader 0))

(defun apply-reader (n f)
  (if (zerop n)
      (funcall f '(0))
      (+ n (apply-reader (1- n) f))))

(defun dynamic-batch (n)
  (apply-reader n *offset-reader*))

;; A service outside the approved set still needs the ordinary machine.
(defun expose-batch (n)
  (if (zerop n) (length nil) (+ n (expose-batch (1- n)))))
