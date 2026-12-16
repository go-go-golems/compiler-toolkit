(defvar *home* 99)
(defvar *home* -1)
(defparameter *trace* nil)
(defparameter *writes* 0)
(defparameter *cleanups* 0)
(defparameter *cleaned* nil)

(defun suspended (n &optional (bias 2 given))
  (let ((boxed 0))
    (labels ((advance (i)
               (if (zerop i) boxed
                   (progn (incf boxed bias) (advance (1- i))))))
      (multiple-value-bind (total supplied)
          (catch :packet
            (unwind-protect
                 (throw :packet (values (advance n) given))
              (push :exit *trace*)))
        (values total supplied (multiple-value-call #'list (values n bias) (values))
                (unwind-protect
                     (progv '(*home*) '(7) *home*)
                  (push :ordinary *trace*))
                *home* (reverse *trace*))))))

(defun jump ()
  (let ((x (list 0)))
    (block stop
      (tagbody again
        (let ((v x) (s (car x)))
          (declare (special s))
          (unwind-protect
               (funcall (lambda ()
                          (if (zerop s)
                              (go again)
                              (return-from stop (values s (copy-list x))))))
            (incf (car v))))))))

(defun guarded (n)
  (incf *writes*)
  (change-cell *writes*)
  (values (* n n) *writes*))

(defun protected-scope (leave)
  (let ((saved (cons 4 7)))
    (catch :stop
      (unwind-protect
           (progn (if leave (throw :stop :interrupted)) (let () 0) (setq saved nil))
        (setq *cleaned* (list saved (incf *cleanups*)))))))

(defun witness () *cleaned*)

;; A bound function stays in generated code. Exercise the guard's zero cell.
(defun missing-function ()
  (handler-case #'absent (undefined-function () :undefined)))
