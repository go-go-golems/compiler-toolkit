;;;; Runs in a private directory populated by 46-runs.py.
(in-package #:cl-user)

(defvar *ctk-clock* (probe-file "measure"))
(defun cpu ()
  (if *ctk-clock* (round (* 1000000 (get-internal-run-time)) internal-time-units-per-second) 0))

(defun answer (text)
  (format t "~&PACKET ~A~%" text)
  (finish-output))

(defun greeting () (answer (format nil "READY ~A" (lisp-implementation-version))))
(greeting)
(assert (string= (read-line) "BOOT"))
(defparameter *boot* (cpu))
(load "asdf.lisp" :verbose nil :print nil)
(asdf:initialize-source-registry
  `(:source-registry (:directory ,(truename "sample/")) :ignore-inherited-configuration))
(asdf:initialize-output-translations
  `(:output-translations (t ,(namestring (merge-pathnames "cache/" (truename "."))))
                         :ignore-inherited-configuration))
(load "46-protocol.lisp")
(answer (format nil "BOOT ~D ~A" (- (cpu) *boot*) (asdf:asdf-version)))

(defun worker ()
  (loop for op = (read-line *standard-input* nil nil) while op
        do (let* ((start (cpu)) (allocated (sb-ext:get-bytes-consed))
                  (result
                    (cond ((equal op "LOAD")
                           (asdf:load-system "sample") 0)
                          ((equal op "STEP") (ctk-next))
                          ((equal op "SAVE")
                           (sb-ext:save-lisp-and-die "sample.core" :toplevel #'resume-worker))
                          ((equal op "END") (return))
                          (t (ctk-batch (parse-integer op))))))
             (answer (format nil "~A ~D ~D ~D~A" op (- (cpu) start)
                           (- (sb-ext:get-bytes-consed) allocated) result
                           (if (equal op "LOAD") (ctk-actions) ""))))))

(defun resume-worker ()
  (greeting)
  (worker)
  (sb-ext:exit))
(worker)
