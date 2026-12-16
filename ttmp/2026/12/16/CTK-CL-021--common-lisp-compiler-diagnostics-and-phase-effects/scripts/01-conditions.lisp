(in-package #:cl-user)

(defvar *events* nil)
(defvar *muffle* t)
(defun truth (value) (not (null value)))

(defun exterior-warning (condition)
  (push (if (typep condition 'style-warning) :style :warning) *events*)
  (let ((restart (find-restart 'muffle-warning condition)))
    (when (and restart *muffle*) (invoke-restart restart))))

(defmacro inspect-expansion (case)
  (ecase case
    (:clean 17)
    (:caught-error (handler-case (error "handled in the macro") (error () 17)))
    (:caught-type (handler-case (parse-integer "not-a-number") (error () 17)))
    (:caught-warning (handler-bind ((warning #'muffle-warning)) (warn "handled inside")) 17)
    (:declined (handler-bind ((warning (lambda (c) (declare (ignore c)) nil))) (warn "passed on")) 17)
    ((:style :audible-style) (warn (make-condition 'style-warning)) 17)
    ((:warning :audible-warning) (warn "outward warning") 17)
    (:silent-signal (signal (make-condition 'style-warning)) 17)
    (:plain-signal (signal (make-condition 'condition)) 17)
    (:child
       (multiple-value-bind (fn warned failed)
           (compile nil '(lambda () (inspect-expansion :warning)))
         (push (list :inner (truth warned) (truth failed)) *events*)
         (funcall fn)))
    (:nested-caught
       (multiple-value-bind (fn warned failed)
           (compile nil '(lambda () (inspect-expansion :caught-error)))
         (push (list :inner (truth warned) (truth failed)) *events*)
         (funcall fn)))
    (:declaration '(locally (declare (special 10)) 17))
    (:broken '(if t))
    (:repaired 19)))

(defun diagnostic-packet (kind probe file)
  (let ((*events* nil)
        (*muffle* (not (member probe '(:audible-warning :audible-style)))))
    (handler-case
        (multiple-value-bind (product warned failed)
            (handler-bind ((warning #'exterior-warning))
              (ecase kind
                (:compile
                 (compile nil (list 'lambda nil (list 'inspect-expansion probe))))
                (:file (compile-file file :print nil :verbose nil))))
          (list :return (cond ((functionp product) :function)
                              ((pathnamep product) :file)
                              ((null product) :absent)
                              (t :other))
                (truth warned) (truth failed) (reverse *events*)))
      (error (c)
        (list :condition (if (typep c 'program-error) :program-error :error)
              (reverse *events*))))))
