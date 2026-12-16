(defparameter *stores* 0)
(defparameter *signals* 0)
(defparameter *cleanups* 0)
(defparameter *last-condition* nil)
(defparameter *place* :outer)

(defun at-limit (mode transfer)
  (let ((*place* :inner))
    (handler-bind
        ((storage-condition
           (lambda (c)
             (incf *signals*)
             (setq *last-condition* c)
             (track :handler)
             (when (eq mode :handler-limit)
               (track :hard)
               (make-array 0))
             (funcall transfer))))
      (unwind-protect
           (progn
             (incf *stores*)
             (track :pad)
             (make-array 0))
        (incf *cleanups*)
        (track :cleanup)
        (when (eq mode :cleanup-limit)
          ;; There is now plenty of room, but the selected transfer has
          ;; not reached its destination. Local completion is unrelated.
          (track :drop)
          (catch :local (throw :local nil))
          (track :hard)
          (make-array 0))))))

(defun resume-at (mode)
  (ecase mode
    (:block
     (handler-case (at-limit mode (lambda () nil))
       (storage-condition () (track :selected))))
    ((:catch :handler-limit :cleanup-limit)
     (catch 'done
       (at-limit mode (lambda () (throw 'done nil)))))
    (:tag
     (tagbody
       (at-limit mode (lambda () (go reached)))
       (track :wrong)
      reached)))
  (track :drop)
  (values (type-of *last-condition*) *place*))

(defun sequence-of-exits ()
  (resume-at :block)
  (resume-at :catch)
  (resume-at :tag)
  (resume-at :block))

(defun state-of-exits ()
  (values *stores* *signals* *cleanups* *place* (type-of *last-condition*)))
