(in-package #:receipt-wire)
(eval-when (:compile-toplevel) (note :schema-compile))
(eval-when (:load-toplevel) (note :schema-load))

(defparameter *version-byte* 1)

(defun width-bits (text)
  ;; The format permits an omitted count, written as "default".
  (handler-case (parse-integer text)
    (parse-error (condition)
      (if (string= text "default") 24 (error condition)))))

(defun checked-field (n width)
  (unless (and (integerp n) (<= 0 n) (< n (ash 1 width)))
    (error "Field outside unsigned width ~D" width))
  n)

(defmacro define-layout (&rest fields)
  (note :expand)
  (let ((offset 8) (parameters nil) (encode nil) (decode nil))
    (dolist (field fields)
      (destructuring-bind (name text) field
        (let ((width (width-bits text)))
          (push name parameters)
          (push `(ash (checked-field ,name ,width) ,offset) encode)
          (push `(ldb (byte ,width ,offset) record) decode)
          (incf offset width))))
    `(progn
       (eval-when (:compile-toplevel) (note :generated-compile))
       (eval-when (:load-toplevel) (note :generated-load))
       (defun packet ,(nreverse parameters)
         (logior ,*version-byte* ,@(nreverse encode)))
       (defun unpack (record)
         (unless (= (ldb (byte 8 0) record) ,*version-byte*)
           (error "Unexpected receipt version"))
         (values ,@(nreverse decode))))))
