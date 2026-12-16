(defparameter *rows* 0)
(defparameter *cleanups* 0)

(defun query (action)
  (setq *rows* 0)
  (let ((db (ctk-sqlite:open-database)))
    (handler-case
        (catch 'done
          (unwind-protect
               (progn
                 (ctk-sqlite:exec db "create table items(id integer primary key, label text);
                   insert into items values(1,'水🙂'),(2,''),(3,null)")
                 (ctk-sqlite:exec db "select id,label from items order by id"
                   (lambda (row names)
                     (incf *rows*)
                     (collect-row)
                     (eq :stopped
                         (ctk-sqlite:exec db "select count(*) as n from items"
                           (lambda (inner labels)
                             (collect-row)
                             (case action
                               (:stop t)
                               (:fail (error "row failure ~D" *rows*))
                               (:throw (throw 'done (values (list row names) (list inner labels))))
                               (:finish nil))))))))
            (collect-row)
            (ctk-sqlite:close-database db)
            (incf *cleanups*)))
      (error (c) (values :row-error (princ-to-string c))))))

(defun next ()
  (ctk-sqlite:with-database (db)
    (let ((version nil))
      (ctk-sqlite:exec db "select sqlite_version()"
        (lambda (row names)
          (declare (ignore names))
          (setq version (aref row 0))
          nil))
      (values version *rows* *cleanups*))))
