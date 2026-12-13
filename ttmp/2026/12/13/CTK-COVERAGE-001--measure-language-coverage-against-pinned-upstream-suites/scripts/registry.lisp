;; Register the suite, leaving the tests pending. Follow the two loaders in
;; doit.lsp. Observe the registry tail after each chapter in gclload2.lsp.
(load "gclload1.lsp")
(in-package :cl-test)

(with-open-file (out "inventory.tsv" :direction :output :if-exists :error)
  (let ((chapters (make-hash-table :test #'eq)))
    (with-open-file (stream "gclload2.lsp")
      (loop for form = (read stream nil nil) while form
            do (ecase (first form)
                 (in-package (assert (eq *package* (find-package (second form)))))
                 (load
                  (let ((before rt::*entries-tail*)
                        (chapter (second form)))
                    (load chapter)
                    (loop for entry in (cdr before)
                          do (setf (gethash entry chapters) chapter)))))))
    (dolist (entry (cdr rt::*entries*))
      (let ((name (rt::name entry)))
        (format out "~A~C~A~C~A~%"
                (or (gethash entry chapters) (error "Untracked test ~S" name)) #\Tab
                (cond ((member name '(load-pathname.1 load-truename.1)) "omitted-by-doit")
                      ((rt::has-disabled-note entry) "disabled")
                      ((rt::pend entry) "pending")
                      (t "other"))
                #\Tab name)))))
