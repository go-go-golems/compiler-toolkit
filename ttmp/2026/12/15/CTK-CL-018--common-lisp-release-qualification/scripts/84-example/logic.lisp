(defpackage #:client (:use #:cl) (:export #:next))
(in-package #:client)
(defun next ()
  (provider:advance (car (load-time-value (list 40) nil))))
