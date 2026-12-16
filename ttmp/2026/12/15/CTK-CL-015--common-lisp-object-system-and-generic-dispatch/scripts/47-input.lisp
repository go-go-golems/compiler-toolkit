;;; Shared source for the independent whole-compiler and execution comparison.
;;; Each entry consumes the entire byte domain in the steady-state runs.
(in-package "CL-USER")

(defclass reading () ((magnitude :initarg :magnitude :accessor magnitude)))
(defclass adjusted (reading) ())
(defparameter *plain* (make-instance 'reading :magnitude 3))
(defparameter *adjusted* (make-instance 'adjusted :magnitude 5))

(defgeneric measure (sample mode))
(defmethod measure ((sample reading) mode) (magnitude sample))
(defmethod measure ((sample adjusted) mode) (1+ (call-next-method)))
(defmethod measure ((sample reading) (mode (eql :raw))) 7)
(defgeneric combined (sample) (:method-combination +))
(defmethod combined + ((sample reading)) 3)
(defmethod combined + ((sample adjusted)) 5)

(defun sum-kernel (n)
  (let ((total 0)) (dotimes (i n total) (incf total i))))

(defun integer-kernel (n)
  (let ((total 0) (base (ash 1 100)))
    (dotimes (i n total) (incf total (mod (+ base i) 257)))))

(defun make-adder (x) (lambda (v) (incf x v)))
(defun closure-kernel (n)
  (let ((f (make-adder 0)) (total 0))
    (dotimes (i n total) (incf total (funcall f i)))))

(defun list-kernel (n)
  (let ((xs nil))
    (dotimes (i n) (push i xs))
    (reduce #'+ (nreverse xs) :initial-value 0)))

(defun vector-kernel (n)
  (let ((v (make-array n :element-type '(unsigned-byte 8))) (total 0))
    (dotimes (i n) (setf (aref v i) (- 255 i)))
    (dotimes (i n total) (incf total (aref v i)))))

(defun hash-kernel (n)
  (let ((table (make-hash-table)) (total 0))
    (dotimes (i n) (setf (gethash i table) i))
    (dotimes (i n total) (incf total (gethash (- n i 1) table)))))

(defun transfer-value (i) (if (evenp i) (throw 'answer i) (- i)))
(defun transfer-kernel (n)
  (let ((total 0))
    (dotimes (i n total) (incf total (catch 'answer (transfer-value i))))))

(defun format-kernel (n)
  (let ((total 0))
    (dotimes (i n total) (incf total (length (format nil "~D" i))))))

(defun uniform-kernel (n)
  (let ((total 0))
    (dotimes (i n total) (incf total (measure *plain* :normal)))))

(defun alternating-kernel (n)
  (let ((total 0))
    (dotimes (i n total) (incf total (measure (if (evenp i) *plain* *adjusted*) :normal)))))

(defun eql-kernel (n)
  (let ((total 0))
    (dotimes (i n total) (incf total (measure *plain* (if (evenp i) :normal :raw))))))

(defun combination-kernel (n)
  (let ((total 0))
    (dotimes (i n total) (incf total (combined *adjusted*)))))

(defun new-kernel (n)
  (let ((total 0))
    (dotimes (i n total) (incf total (magnitude (make-instance 'reading :magnitude i))))))
