;; DATA defines *module-count* and *edges*. An edge (a b) means a imports b.
;; All state belongs to one single-threaded service instance.
(defvar *imports* (make-array *module-count* :initial-element nil))
(defvar *consumers* (make-array *module-count* :initial-element nil))
(defvar *pending* (make-array *module-count* :initial-element 0))
(defvar *forward* (make-array *module-count* :initial-element nil))
(defvar *backward* (make-array *module-count* :initial-element nil))

(defun index-dependencies ()
  (dolist (edge *edges*)
    (let ((u (car edge)) (v (cadr edge)))
      (setf (svref *imports* u) (cons v (svref *imports* u)))
      (setf (svref *consumers* v) (cons u (svref *consumers* v))))))
(index-dependencies)

(defun mark-reachable (adjacency start reached)
  (dotimes (i *module-count*) (setf (svref reached i) nil))
  (let ((end 1))
    (setf (svref reached start) t (svref *pending* 0) start)
    ;; Each vertex is marked on insertion, so end cannot exceed *module-count*.
    (do ((read-index 0 (1+ read-index)))
        ((>= read-index end) end)
      (dolist (v (svref adjacency (svref *pending* read-index)))
        (unless (svref reached v)
          (setf (svref reached v) t (svref *pending* end) v)
          (incf end))))))

(defun full-report ()
  (let ((impact nil) (component nil))
    (dotimes (i *module-count*)
      (when (svref *backward* i)
        (push i impact)
        (when (svref *forward* i) (push i component))))
    (list (nreverse impact) (nreverse component))))

(defun report-value ()
  ;; Pack two bounded weighted sums. Several sets can have the same sum.
  ;; The FULL protocol checks their members individually before timing.
  (let ((impact 0) (component 0))
    (dotimes (i *module-count*)
      (when (svref *backward* i)
        (incf impact (1+ i))
        (when (svref *forward* i) (incf component (1+ i)))))
    (+ (* impact (1+ (* *module-count* *module-count*))) component)))

(defun module-report (module detailed)
  (mark-reachable *imports* module *forward*)
  (mark-reachable *consumers* module *backward*)
  (if detailed (full-report) (report-value)))

(defun build-report (module detailed)
  ;; The service asks for an exact set, a checked scalar, or one full sweep.
  (if module (module-report module detailed)
      (let ((total 0))
        (dotimes (i *module-count* total)
          (incf total (module-report i nil))))))
