;; Read-time literals exercise the compiled-file graph. The runtime builds
;; separate writable storage so the test never updates a literal.
(defvar *seed*
  '#.(let ((v (make-array 3 :element-type '(unsigned-byte 8)
                            :initial-contents '(0 128 255))))
       (list v (make-array 2 :element-type '(mod 256)
                             :displaced-to v :displaced-index-offset 1))))
(defvar *cycle* '#1=(x . #1#))
(defvar *installs* 0)
(incf *installs*)
(defvar *base* (make-array 3 :element-type '(unsigned-byte 8)
                           :initial-contents '(1 254 3)))
(defvar *view* (make-array 1 :element-type '(unsigned-byte 8)
                            :displaced-to *base* :displaced-index-offset 1))

(defun next (delta)
  (let ((state (load-time-value (list 40) nil)))
    (setf (aref *view* 0) (mod (+ (aref *view* 0) delta) 256))
    (values (incf (car state) delta)
            *installs*
            (aref *base* 1)
            (eq *base* (array-displacement *view*))
            (eq *cycle* (cdr *cycle*))
            (eq (first *seed*) (array-displacement (second *seed*)))
            (array-element-type (second *seed*))
            (coerce (second *seed*) 'list))))
