(in-package #:event-report)

(defun summarize (input)
  "Read one request per line. Return sorted service rows and rejected line numbers.
Each row gives service, request count, server errors, slow requests, mean duration
and median duration. Durations are in milliseconds."
  (let ((groups (make-hash-table :test 'equal)) (rejected nil))
    (loop for number from 1
          for line = (read-line input nil)
          for request = (and line (parse-request line))
          while line
          if request do (push request (gethash (request-service request) groups))
          else do (push number rejected))
    (values
     (loop for service in (sort (alexandria:hash-table-keys groups) #'string<)
           for requests = (gethash service groups)
           for durations = (mapcar #'request-duration requests)
           collect (list service (length requests)
                         (count-if (lambda (r) (>= (request-status r) 500)) requests)
                         (count-if #'request-slow requests)
                         (alexandria:mean durations)
                         (alexandria:median durations)))
     (nreverse rejected))))
