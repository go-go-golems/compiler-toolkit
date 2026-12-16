;; All forms are supported by both revisions. The image records an already
;; advanced load-time value. A source rebuild starts with a new cell.
(defvar *installs* 0)
(incf *installs*)
(defun advance (delta)
  (let ((state (load-time-value (list 10) nil)))
    (values (incf (car state) delta) *installs*)))
