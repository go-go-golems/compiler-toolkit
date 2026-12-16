(in-package #:event-report)

(defmacro slow-response-p (milliseconds)
  `(>= ,milliseconds 400))
