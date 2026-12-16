(in-package :cl-user)
(sb-alien:load-shared-object (namestring (truename "sqlite.so")))
(sb-alien:define-alien-type utf8 (sb-alien:c-string :external-format :utf-8))
(sb-alien:define-alien-type texts (* utf8))
(sb-alien:define-alien-routine ("bench_open" %db-open) sb-sys:system-area-pointer (diagnosis (* utf8)))
(defun db-open ()
  (sb-alien:with-alien ((message utf8))
    (values (%db-open (sb-alien:addr message)) message)))
(sb-alien:define-alien-routine ("bench_close" db-close) sb-alien:void (db sb-sys:system-area-pointer))
(sb-alien:define-alien-routine ("bench_exec" db-exec) sb-alien:int
  (db sb-sys:system-area-pointer) (sql utf8)
  (visit (* (function sb-alien:int sb-alien:unsigned-long texts sb-alien:unsigned-long texts)))
  (diagnosis (* utf8)))

(defvar *db-row*)
(defvar *db-escape*)
(defun text-row (n items)
  (let ((row (make-array n)))
    (dotimes (i n row) (setf (aref row i) (sb-alien:deref items i)))))

;; A callback must return normally to SQLite before propagating an error.
(sb-alien:define-alien-callable deliver-row sb-alien:int
    ((n sb-alien:unsigned-long) (row texts) (m sb-alien:unsigned-long) (labels texts))
  (handler-case (if (funcall *db-row* (text-row n row) (text-row m labels)) 1 0)
    (error (c) (setf *db-escape* c) 1)))

(defun visit-rows (db sql *db-row*)
  (let ((*db-escape* nil))
    (sb-alien:with-alien ((message utf8))
      (let ((rc (db-exec db sql (sb-alien:alien-sap (sb-alien:alien-callable-function 'deliver-row))
                         (sb-alien:addr message))))
        (when *db-escape* (error *db-escape*))
        (when message (error "~A" message))
        rc))))
