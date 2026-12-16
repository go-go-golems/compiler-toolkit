// Each caller holds a live pair while the callee allocates and collects.
// The trailing pair ensures the entry poll has something to move even on the first trip.
export function traversal(kind, depth) {
  const step = (callee, pass = '') => `(if (= n 0) (car last) (${callee} ${pass}(- n 1) (cons n '())))`;
  const definitions = {
    self: `(define (walk n last) ${step('walk')})`,
    known: `(define (walk n last) ${step('other')})
            (define (other n last) ${step('walk')})`,
    indirect: `(define (walk f n last) ${step('f', 'f ')})`,
    recurse: `(define (walk n last)
                 (if (= n 0) (car last)
                     (let ((r (walk (- n 1) (cons n '()))))
                       (if (= (car last) (+ n 1)) r #f))))`,
  };
  return { name: kind + '-' + depth, expected:42, source: `${definitions[kind]}
    (let* ((dead (cons #f '()))
           (saved (cons 42 '()))
           (answer (walk ${kind === 'indirect' ? 'walk ' : ''}${depth} (cons ${depth + 1} '()))))
      (if (= answer 1) (car saved) #f))` };
}

export const merge = {
  name: 'merge', expected: '(41 42)', trace: true,
  source: `(define (touch) #t)
    (define (choose flag x)
      (let ((dead (cons 0 '())) (p (cons x '())))
        (if flag (touch) #f)
        (car p)))
    (let* ((ops (cons choose #f)) (f (car ops)))
      (list (f #f 41) (f #t 42)))`,
};

export const cycle = {
  name: 'cycle', expected: 42,
  source: `(define (make x)
      (cons (lambda () (set! x (+ x 1))) (lambda () x)))
    (define (call f) (f))
    (let* ((garbage (list 0 1 2)) (fs (make 40))
           (ring (cons fs '())) (v (vector ring ring)))
      (set-cdr! ring v)
      (call (car fs))
      (call (car (car (vector-ref v 0))))
      (and (eq? v (cdr (vector-ref v 1)))
           (eq? fs (car (vector-ref v 0)))
           (call (cdr fs))))`,
};

// Check identity in Scheme before serializing. Printing the same list twice
// would give the same text for two unrelated but equal lists.
export const shared = {
  name: 'shared', expected: '((42) (42))',
  source: `(define (touch p)
      (set-car! p 42)
      (cons p '()))
    (let* ((discard (list 1 2 3)) (p (cons 41 '())) (both (cons p p))
           (back (touch (cdr both))))
      (and (eq? p (car back))
           (eq? (car both) (cdr both))
           (cons (car both) back)))`,
};
