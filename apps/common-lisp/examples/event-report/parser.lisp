(in-package #:event-report)

(defstruct request service status duration slow)

(defparameter *scanner*
  (cl-ppcre:create-scanner
    "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z ([a-z-]+) [A-Z]+ /[^ ]* ([1-5][0-9]{2}) ([0-9]+)ms$"))

(defun parse-request (line)
  (multiple-value-bind (match fields) (cl-ppcre:scan-to-strings *scanner* line)
    (when match
      (let ((duration (parse-integer (aref fields 2))))
        (make-request :service (aref fields 0)
                      :status (parse-integer (aref fields 1))
                      :duration duration
                      :slow (slow-response-p duration))))))
