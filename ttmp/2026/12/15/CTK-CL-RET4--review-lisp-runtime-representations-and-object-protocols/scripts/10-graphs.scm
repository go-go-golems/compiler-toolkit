(import (scheme base) (ctk observe))

;; The low three bits select the roots. Each successive group of three
;; selects one vertex's outgoing edges. Destination j always uses slot j.
(define (select! v bits a b c)
  (if (odd? bits) (vector-set! v 0 a))
  (if (odd? (quotient bits 2)) (vector-set! v 1 b))
  (if (odd? (quotient bits 4)) (vector-set! v 2 c)))

(define (build id)
  (let ((roots (make-vector 3 #f))
        (a (make-vector 3 #f)) (b (make-vector 3 #f)) (c (make-vector 3 #f)))
    (select! a (quotient id 8) a b c)
    (select! b (quotient id 64) a b c)
    (select! c (quotient id 512) a b c)
    (select! roots id a b c)
    roots))

;; Its entry polls the collector while the caller holds roots.
(define (suspend) #t)

;; The first arrival at slot j fixes j's identity. Count only repeats
;; that are eq? to the first, including back edges and duplicate roots.
(define (visit seen j v)
  (cond ((not v) 0)
        ((vector-ref seen j) (if (eq? v (vector-ref seen j)) 1 0))
        (else
          (vector-set! seen j v)
          (scan seen v))))

(define (scan seen row)
  (+ (visit seen 0 (vector-ref row 0))
     (visit seen 1 (vector-ref row 1))
     (visit seen 2 (vector-ref row 2))))

(define (mask v)
  (if v
      (+ (if (vector-ref v 0) 1 0) (if (vector-ref v 1) 2 0) (if (vector-ref v 2) 4 0))
      0))

(define (distinct a b)
  (if (and a b (not (eq? a b))) 1 0))

(define (trial id)
  (let ((roots (build id)))
    (observe! #f)
    (suspend)
    (observe! #t)
    (let* ((seen (make-vector 3 #f))
           (aliases (scan seen roots))
           (a (vector-ref seen 0)) (b (vector-ref seen 1)) (c (vector-ref seen 2)))
      (observe! id)
      (observe! (mask roots))
      (observe! (mask seen))
      (observe! (mask a))
      (observe! (mask b))
      (observe! (mask c))
      (observe! aliases)
      (observe! (+ (distinct a b) (distinct a c) (distinct b c))))))

;; 2^(3 + 3*3) distinct cases, one program per lowering.
(let loop ((id 0))
  (if (= id 4096) id (begin (trial id) (loop (+ id 1)))))
