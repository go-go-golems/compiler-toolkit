;;;; Extensible streams. Methods execute in the caller's dynamic environment.
;;;; Loading this implementation module requires no host file privileges.
(in-package #:common-lisp-user)
(defpackage #:ctk.gray
  (:use #:common-lisp)
  (:export #:fundamental-stream #:fundamental-input-stream #:fundamental-output-stream
           #:fundamental-character-stream #:fundamental-binary-stream
           #:fundamental-character-input-stream #:fundamental-character-output-stream
           #:fundamental-binary-input-stream #:fundamental-binary-output-stream
           #:stream-read-char #:stream-unread-char #:stream-read-char-no-hang
           #:stream-peek-char #:stream-listen #:stream-read-line #:stream-clear-input
           #:stream-write-char #:stream-line-column #:stream-start-line-p
           #:stream-write-string #:stream-terpri #:stream-fresh-line
           #:stream-finish-output #:stream-force-output #:stream-clear-output
           #:stream-advance-to-column #:stream-read-byte #:stream-write-byte
           #:stream-read-sequence #:stream-write-sequence #:stream-file-position))
(in-package #:ctk.gray)

(defclass fundamental-stream (standard-object stream) ((open :initform t)))
(defclass fundamental-input-stream (fundamental-stream) ())
(defclass fundamental-output-stream (fundamental-stream) ())
(defclass fundamental-character-stream (fundamental-stream) ())
(defclass fundamental-binary-stream (fundamental-stream) ())
(defclass fundamental-character-input-stream (fundamental-input-stream fundamental-character-stream) ())
(defclass fundamental-character-output-stream (fundamental-output-stream fundamental-character-stream) ())
(defclass fundamental-binary-input-stream (fundamental-input-stream fundamental-binary-stream) ())
(defclass fundamental-binary-output-stream (fundamental-output-stream fundamental-binary-stream) ())

(defmethod close ((s fundamental-stream) &key abort)
  (declare (ignore abort))
  (setf (slot-value s 'open) nil)
  t)
(defmethod open-stream-p ((s fundamental-stream)) (slot-value s 'open))
(defmethod input-stream-p ((s fundamental-stream)) (typep s 'fundamental-input-stream))
(defmethod output-stream-p ((s fundamental-stream)) (typep s 'fundamental-output-stream))
(defmethod interactive-stream-p ((s fundamental-stream)) nil)
(defmethod stream-element-type ((s fundamental-character-stream)) 'character)
(defmethod stream-element-type ((s fundamental-binary-stream)) '(unsigned-byte 8))
(defmethod stream-element-type ((s fundamental-stream)) t)
(defmethod stream-external-format ((s fundamental-stream)) :default)

;; Character and byte reads use the value :EOF, separate from NIL (would block).
(defgeneric stream-read-char (stream))
(defgeneric stream-unread-char (stream character))
(defgeneric stream-read-byte (stream))
(defgeneric stream-write-byte (stream byte))
(defgeneric stream-write-char (stream character))

(defmethod stream-read-char-no-hang ((s fundamental-character-input-stream))
  (stream-read-char s))
(defmethod stream-peek-char ((s fundamental-character-input-stream))
  (let ((c (stream-read-char s)))
    (unless (eq c :eof) (stream-unread-char s c))
    c))
(defmethod stream-listen ((s fundamental-character-input-stream))
  (let ((c (stream-read-char-no-hang s)))
    (when (and c (not (eq c :eof))) (stream-unread-char s c) t)))
(defmethod stream-listen ((s fundamental-input-stream)) nil)
(defmethod stream-clear-input ((s fundamental-input-stream)) nil)
(defmethod stream-read-line ((s fundamental-character-input-stream))
  (let ((line (make-array 0 :element-type 'character :adjustable t :fill-pointer 0)))
    (loop for c = (stream-read-char s)
          until (or (eq c :eof) (char= c #\Newline))
          do (vector-push-extend c line)
          finally (return (values line (eq c :eof))))))

(defmethod stream-line-column ((s fundamental-output-stream)) nil)
(defmethod stream-start-line-p ((s fundamental-output-stream)) (eql (stream-line-column s) 0))
(defmethod stream-terpri ((s fundamental-character-output-stream))
  (stream-write-char s #\Newline)
  nil)
(defmethod stream-fresh-line ((s fundamental-character-output-stream))
  (unless (stream-start-line-p s) (stream-terpri s) t))
(defmethod stream-advance-to-column ((s fundamental-character-output-stream) column)
  (let ((now (stream-line-column s)))
    (when now
      (loop repeat (max 0 (- column now)) do (stream-write-char s #\Space))
      t)))
(defmethod stream-write-string ((s fundamental-character-output-stream) string
                                &optional (start 0) end)
  (loop for i from start below (or end (length string))
        do (stream-write-char s (char string i)))
  string)
(defmethod stream-finish-output ((s fundamental-output-stream)) nil)
(defmethod stream-force-output ((s fundamental-output-stream)) (stream-finish-output s))
(defmethod stream-clear-output ((s fundamental-output-stream)) nil)

;; The caller supplies validated, explicit sequence bounds. A specialized
;; method can transfer an entire block. These defaults use individual items.
(defmethod stream-read-sequence ((s fundamental-input-stream) sequence start end)
  (let ((charp (subtypep (stream-element-type s) 'character)))
    (loop for i from start below end
          for item = (if charp (stream-read-char s) (stream-read-byte s))
          when (eq item :eof) return i
          do (setf (elt sequence i) item)
          finally (return end))))
(defmethod stream-write-sequence ((s fundamental-output-stream) sequence start end)
  (loop for i from start below end for item = (elt sequence i)
        do (if (characterp item) (stream-write-char s item) (stream-write-byte s item)))
  sequence)
(defmethod stream-file-position ((s fundamental-stream)) nil)
(defmethod (setf stream-file-position) (position (s fundamental-stream))
  (declare (ignore position)) nil)
(provide :ctk-gray)
