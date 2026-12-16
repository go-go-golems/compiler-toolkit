(defpackage #:provider (:use #:cl) (:export #:advance))
(in-package #:provider)
(defmacro advance (place) `(incf ,place 1))
