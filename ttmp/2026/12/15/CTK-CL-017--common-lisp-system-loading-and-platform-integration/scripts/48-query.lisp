(in-package #:sample)

;; The application owns the counter. Its value survives restoring this image.
;; Recompiling the provider replaces NEXT and installs a fresh load-time cell.
(defvar *reports* 0)

(defun report ()
  (let ((rows nil))
    (ctk-sqlite:with-database (db)
      (ctk-sqlite:exec db
        "create table events(k text,n integer);
         insert into events values('x',4),('y',11),('x',3);
         begin; insert into events values('z',5); rollback")
      (ctk-sqlite:exec db
        "select k, sum(n) as total from events group by k order by k"
        (lambda (row columns)
          (cl-user::observe-row)
          (assert (equalp columns #("k" "total")))
          (push (list (aref row 0) (parse-integer (aref row 1)) (next)) rows)
          nil)))
    (values (incf *reports*) (nreverse rows))))
