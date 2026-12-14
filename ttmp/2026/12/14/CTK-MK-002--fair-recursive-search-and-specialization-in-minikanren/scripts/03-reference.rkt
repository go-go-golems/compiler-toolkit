#lang racket
(require hosted-minikanren json)
(defrel (append-o xs ys zs)
  (conde [(== xs '()) (== ys zs)]
         [(fresh (a d t)
            (== xs (cons a d))
            (== zs (cons a t))
            (append-o d ys t))]))
(defrel (reverse-o xs ys)
  (conde [(== xs '()) (== ys '())]
         [(fresh (a d t)
            (== xs (cons a d))
            (reverse-o d t)
            (append-o t (list a) ys))]))
(defrel (even-o xs)
  (conde [(== xs '())]
         [(fresh (x d) (== xs (cons x d)) (odd-o d))]))
(defrel (odd-o xs)
  (fresh (x d) (== xs (cons x d)) (even-o d)))
;; This pinned runtime suspends a multi-goal definition but a bare
;; self-call can starve the other branches (see upstream tests/test2.rkt).
(defrel (loop-o) succeed (loop-o))
(defrel (left-o q)
  (conde [(left-o q)] [(== q 'again)]))
(defrel (keep-o q)
  (conde [(== q 'bad) (loop-o)] [(== q 'ok)]))
;; The bounded prefixes include a base case and one resumed answer.
(define samples
  (list
    (cons 'split (run* (q) (fresh (x y)
      (append-o x y '(a b c)) (== q (list x y)))))
    (cons 'open (run 2 (q) (fresh (x y z)
      (append-o x y z) (== q (list x y z)))))
    (cons 'reverse (run* (q) (reverse-o '(a b a c) q)))
    (cons 'even (run 2 (q) (even-o q)))
    (cons 'odd (run 2 (q) (odd-o q)))
    (cons 'left (run 2 (q) (left-o q)))
    (cons 'sibling (run 1 (q) (conde [(loop-o)] [(== q 'ok)])))
    (cons 'conjunction (run 1 (q)
      (conde [(== q 'bad)] [(== q 'ok)]) (keep-o q)))))
(write-json (for/hash ([sample samples])
              (values (car sample) (map (lambda (answer) (format "~s" answer)) (cdr sample)))))
(newline)
