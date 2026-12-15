;; Independent observations for apps/common-lisp/test/places.test.ts.
(format t "SBCL ~A~%" (lisp-implementation-version))
(defmacro observe (form)
  `(format t "~S => ~S~%" ',form (multiple-value-list ,form)))

(observe
 (let ((i 0) (a 2) (b 3) (xs (list 4 5)))
   (values (setf a b b (+ a 1))
           (psetq a b b a)
           (psetf (nth (incf i) xs) a a (nth i xs))
           (incf (nth (decf i) xs) (progn (setf (car xs) 7) 2))
           a b xs i)))

(observe
 (let ((a 1) (b 2) (c 3) (d 4))
   (values (multiple-value-list (shiftf (values a b) (values c d) (values 5)))
           a b c d (rotatef (values a b) c) a b c)))

(observe
 (let ((xs (list nil)) (i 0))
   (incf (getf (getf (car (progn (incf i) xs)) :inner) :count (incf i)) (incf i))
   (values (getf (getf (car xs) :inner) :count) i
           (remf (getf (car xs) :inner) :count)
           (remf (getf (car xs) :inner) :count)
           (getf (car xs) :inner))))

(defsetf slot-of (xs &optional (n 0) &key (offset n supplied)) (new)
  `(setf (nth (if ,supplied (+ ,n ,offset) ,offset) ,xs) ,new))


(define-modify-macro addf (&optional (delta 1) &rest more) +)

(observe
 (let ((x 5))
   (symbol-macrolet ((a x))
     (values (addf a) (addf a (setq x 7) 3 5) x))))

(observe
 (let ((x 1) (xs (list 2)))
   (values (shiftf x (car (progn (setq x 7) xs)) 3) x xs)))

;; SBCL 2.2.9 may decline a computed keyword during expansion. Isolate this
;; one known probe, retaining its diagnostic and every earlier observation.
(handler-case
    (eval '(observe
            (let ((xs (list 1 2 3)) (key :offset))
              (setf (slot-of xs) 7 (slot-of xs 1) 8 (slot-of xs 1 key 1) 9)
              xs)))
  (error (e) (format t "Computed-key DEFSETF was rejected by this reference~%~A~%" e)))
