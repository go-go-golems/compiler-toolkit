(in-package #:ctk.library)

;; Advance LEAD up to N cells ahead of TAIL. A bignum N cannot force
;; more steps than there are conses in the spine. Return both the suffix
;; and its predecessor, so NBUTLAST can cut just the one link.
(defun split-tail (list n)
  (check-type list list)
  (check-type n (integer 0 *))
  (let ((lead list) (tail list) (previous nil))
    (tagbody
     offset
       (when (or (atom lead) (zerop n)) (go advance))
       (setq lead (cdr lead) n (1- n))
       (go offset)
     advance
       (when (consp lead)
         (setq lead (cdr lead) previous tail tail (cdr tail))
         (go advance)))
    (values tail previous)))

(defun last (list &optional (n 1))
  (values (split-tail list n)))

(defun nbutlast (list &optional (n 1))
  (multiple-value-bind (tail previous) (split-tail list n)
    (declare (ignore tail))
    (when previous
      (unless (zerop n) (rplacd previous nil))
      list)))

(defun revappend (list tail)
  (dolist (item list tail)
    (setq tail (cons item tail))))

(defun nreconc (list tail)
  (tagbody
   next
     (unless (endp list)
       (let ((rest (cdr list)))
         (rplacd list tail)
         (setq tail list list rest))
       (go next)))
  tail)

;; Stop only on the original tail. On a miss LDIFF must copy the
;; terminating atom too. Reversing a private prefix keeps all source
;; links intact and makes the scan independent of the call stack.
(defun scan-prefix (list object copy)
  (check-type list list)
  (let ((prefix nil))
    (tagbody
     next
       (when (eql list object)
         (return-from scan-prefix (if copy (nreconc prefix nil) t)))
       (when (atom list)
         (return-from scan-prefix (and copy (nreconc prefix list))))
       (when copy (push (car list) prefix))
       (setq list (cdr list))
       (go next))))

(defun tailp (object list)
  (scan-prefix list object nil))

(defun ldiff (list object)
  (scan-prefix list object t))

(defun butlast (list &optional (n 1))
  (let ((tail (split-tail list n)))
    (if (zerop n) (copy-list list) (ldiff list tail))))

(defun copy-alist (alist)
  (mapcar (lambda (entry) (when entry (cons (car entry) (cdr entry)))) alist))

(defun pairlis (keys data &optional alist)
  (dolist (key keys)
    (when (endp data) (error "PAIRLIS requires as many values as keys"))
    (setq alist (acons key (car data) alist) data (cdr data)))
  (unless (endp data) (error "PAIRLIS requires as many keys as values"))
  alist)
