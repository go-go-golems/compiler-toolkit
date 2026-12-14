#lang racket
;; automata-lib 6abe851b83b18fcdcb8f2b19ab87cdabc90c71ce
(require automata/re automata/machine json)
(define machines
  (list (cons 'suffix (re (seq (star (union "a" "b")) "a" "b")))
        (cons 'nullable (re (star (union epsilon (seq "a" "b")))))
        (cons 'none (re nullset))
        (cons 'epsilon (re epsilon))
        (cons 'either (re (union "a" "b")))
        (cons 'double (re (seq "a" "a")))))
;; Include overlaps, a full repetition and a partial repetition of "ab".
(define (words n)
  (if (zero? n) '(())
      (for*/list ([tail (in-list (words (sub1 n)))] [x '("a" "b")]) (cons x tail))))
(define corpus (append-map words (range 6)))
(write-json
 (hasheq 'words corpus
         'answers (for/hasheq ([m machines])
                    (values (car m) (for/list ([w corpus]) (machine-accepts? (cdr m) w))))))
(newline)
