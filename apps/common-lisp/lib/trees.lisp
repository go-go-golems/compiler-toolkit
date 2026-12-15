(in-package #:ctk.library)

;; MATCH returns an association on success, so a replacement of NIL
;; remains distinct from failure. A frame holds a parent cons while
;; visiting its car. After the car returns, push its result and a NIL
;; marker over the parent while visiting its cdr. A parent is never NIL.
(defun rewrite-tree (node key match destructive)
  (let ((stack nil))
    (tagbody
     visit
       (let ((entry (funcall match (if key (funcall key node) node))))
         (when entry
           (setq node (cdr entry))
           (go resume)))
       (when (consp node)
         (push node stack)
         (setq node (car node))
         (go visit))
     resume
       (unless stack (return-from rewrite-tree node))
       (when (car stack)
         (let ((parent (car stack)))
           (push node stack)
           (push nil stack)
           (setq node (cdr parent)))
         (go visit))
       (pop stack)
       (let* ((left (pop stack)) (parent (pop stack)))
         (setq node
               (cond ((and (eq left (car parent)) (eq node (cdr parent))) parent)
                     (destructive (rplaca parent left) (rplacd parent node))
                     (t (cons left node)))))
       (go resume))))

(defun substitution-test (test supplied test-not negate)
  (when (and supplied negate) (error 'program-error))
  (if negate (complement test-not) test))

(defun replace-matches (new predicate tree key destructive)
  (let ((entry (cons nil new)))
    (rewrite-tree tree key (lambda (x) (and (funcall predicate x) entry)) destructive)))

(defun subst (new old tree &key key (test #'eql supplied) (test-not nil negate))
  (let ((matches (substitution-test test supplied test-not negate)))
    (replace-matches new (lambda (x) (funcall matches old x)) tree key nil)))

(defun nsubst (new old tree &key key (test #'eql supplied) (test-not nil negate))
  (let ((matches (substitution-test test supplied test-not negate)))
    (replace-matches new (lambda (x) (funcall matches old x)) tree key t)))

(defun subst-if (new predicate tree &key key)
  (replace-matches new predicate tree key nil))

(defun nsubst-if (new predicate tree &key key)
  (replace-matches new predicate tree key t))

(defun subst-if-not (new predicate tree &key key)
  (replace-matches new (complement predicate) tree key nil))

(defun nsubst-if-not (new predicate tree &key key)
  (replace-matches new (complement predicate) tree key t))

;; ASSOC compares the projected node against each key in alist order.
;; SUBST above instead compares OLD against the projected node.
(defun sublis (alist tree &key key (test #'eql supplied) (test-not nil negate))
  (let ((matches (substitution-test test supplied test-not negate)))
    (rewrite-tree tree key (lambda (x) (assoc x alist :test matches)) nil)))

(defun nsublis (alist tree &key key (test #'eql supplied) (test-not nil negate))
  (let ((matches (substitution-test test supplied test-not negate)))
    (rewrite-tree tree key (lambda (x) (assoc x alist :test matches)) t)))
