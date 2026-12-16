(defpackage #:receipt-wire
  (:use #:cl)
  (:export #:packet #:unpack #:summary #:history))

(in-package #:receipt-wire)
(defvar *events* nil)
(defun note (event) (push event *events*))
(defun history () (reverse *events*))
