(defparameter *prepared-storage* (make-condition 'storage-condition))
(defparameter *place* :outer)
(defparameter *witness* nil)
(defparameter *writes* 0)

(defun take-rest (&rest args)
  (stamp :entered)
  args)

;; All selectors execute in the same surrounding control environment.
;; Later bounded tests can change the trigger without changing the recovery.
(defun trigger (source)
  (incf *writes*)
  (stamp :begin)
  (ecase source
    (:ordinary :completed)
    (:prepared (error *prepared-storage*))
    (:preflight (make-hash-table :size array-dimension-limit))
    (:arena (make-array 0))
    (:rest (take-rest :one :two))
    (:secondary (car 1))))

(defun guarded (mode source)
  (let ((*place* :inner))
    (handler-bind
        ((error (lambda (c) (declare (ignore c)) (stamp :wrong-type)))
         (storage-condition
           (lambda (condition)
             (stamp :handler)
             (let ((detail (list (type-of condition) *place*)))
               (stamp :detail)
               (when (member mode '(:restart :callback))
                 (invoke-restart 'use-small detail))))))
      (unwind-protect
           (if (eq mode :callback)
               (through-host (lambda () (trigger source)))
               (trigger source))
        (setq *witness* (list *place* :cleanup))
        (stamp :cleanup)))))

(defun demand (mode source)
  (let ((saved (list :saved)))
    (flet ((finish (value)
             (stamp :selected)
             (let ((packet (list saved value *witness* *place*)))
               (stamp :result)
               (values packet *place*))))
      (ecase mode
        (:exact
         (handler-case (guarded mode source)
           (storage-condition (condition) (finish (type-of condition)))))
        (:parent
         (handler-case (guarded mode source)
           (serious-condition (condition) (finish (type-of condition)))))
        ((:restart :debug :callback)
         (restart-case (guarded mode source)
           (use-small (value) (finish value))))
        (:decline (guarded mode source))))))

(defun snapshot ()
  (values *place* *writes* *witness*))
