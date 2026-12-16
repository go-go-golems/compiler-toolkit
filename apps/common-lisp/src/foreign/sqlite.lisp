;; Load once in a fresh CL-USER environment, after registering the C module.
;; Images retain the ordinary Lisp definitions. Restore needs only the module.
(defmacro ctk-sqlite::with-database ((name) &body body)
  "Open a private database and close the original handle on every exit."
  (let ((resource (gensym "DATABASE")))
    `(let ((,resource (ctk-sqlite:open-database)))
       (unwind-protect
            (let ((,name ,resource)) ,@body)
         (ctk-sqlite:close-database ,resource)))))

(defun ctk-sqlite::exec (db sql &optional (visit (constantly nil)))
  "Call VISIT with a vector of nullable text fields and a vector of names.
A true return ends the current batch. Return :COMPLETE or :STOPPED."
  (if (zerop (ctk-sqlite:execute-sql db sql visit)) :complete :stopped))

(export '(ctk-sqlite::with-database ctk-sqlite::exec) :ctk-sqlite)
