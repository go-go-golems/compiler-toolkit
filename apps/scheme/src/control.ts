// Dynamic extent is a persistent list of (before . after) frames. Leaving
// removes a frame before calling after. Entering publishes it after before.
export const control = new Map<string, string>([
  ['%winds', `(let ((current '()))
    (lambda args (if (null? args) current (set! current (car args)))))`],
  ['dynamic-wind', `(lambda (before body after)
    (let ((outer (%winds)))
      (before)
      (%winds (cons (cons before after) outer))
      (let ((result (body)))
        (%winds outer)
        (after)
        result)))`],
  ['%transfer', `(lambda (target)
    (define (enter xs common)
      (unless (eq? xs common)
        (enter (cdr xs) common)
        ((caar xs))
        (%winds xs)))
    (define (contains chain suffix)
      (or (eq? chain suffix) (and (pair? chain) (contains (cdr chain) suffix))))
    (let leave ((here (%winds)))
      (if (contains target here) (enter target here)
          (begin (%winds (cdr here)) ((cdar here)) (leave (%winds))))))`],
  ['call-with-current-continuation', `(lambda (receiver)
    (let ((saved (%winds)))
      (%capture (lambda (resume)
        (receiver (lambda results
          (%transfer saved)
          (resume (apply values results))))))))`],
  ['call/cc', '(lambda (receiver) (call-with-current-continuation receiver))'],
  ['make-parameter', `(lambda (initial . converter)
    (let* ((convert (if (null? converter) (lambda (x) x) (car converter))) (value (convert initial)))
      (lambda args
        (cond ((null? args) value)
              ((null? (cdr args)) (convert (car args)))
              (else (set! value (car args)))))))`],
  ['%parameterize', `(lambda (params vals thunk)
    (let ((new (map (lambda (p v) (p v)) params vals)))
      (define (swap)
        (let ((old (map (lambda (p) (p)) params)))
          (for-each (lambda (p v) (p v #t)) params new)
          (set! new old)))
      (dynamic-wind swap thunk swap)))`],
]);

control.set('%handlers', `(let ((handlers '()))
  (lambda args (if (null? args) handlers (set! handlers (car args)))))`);
control.set('%with-handlers', `(lambda (hs thunk)
  (let ((outer (%handlers)))
    (dynamic-wind (lambda () (%handlers hs)) thunk (lambda () (%handlers outer)))))`);
control.set('with-exception-handler', `(lambda (handler thunk)
  (%with-handlers (cons handler (%handlers)) thunk))`);
control.set('%signal', `(lambda (obj resumable)
  (let ((hs (%handlers)))
    (if (null? hs) (%unhandled obj)
        (%with-handlers (cdr hs)
          (lambda ()
            (let ((result ((car hs) obj)))
              (if resumable result
                  (error "non-continuable exception handler returned" obj))))))))`);
control.set('raise', '(lambda (obj) (%signal obj #f))');
control.set('raise-continuable', '(lambda (obj) (%signal obj #t))');
control.set('error', `(lambda (message . args)
  (raise (%condition (list 'error message args))))`);
control.set('error-object?', '(lambda (obj) (%condition? obj))');
control.set('error-object-message', '(lambda (obj) (cadr (%condition-data obj)))');
control.set('error-object-irritants', '(lambda (obj) (caddr (%condition-data obj)))');
for (const kind of ['file', 'read'])
  control.set(kind + '-error?', `(lambda (obj)
    (and (%condition? obj) (eq? (car (%condition-data obj)) '${kind})))`);
control.set('%check-io', '(lambda (x) (if (%failure? x) (raise (%failure-data x)) x))');
control.set('%guard', `(lambda (handler thunk)
  ((call-with-current-continuation
    (lambda (escape)
      (with-exception-handler
        (lambda (condition) (escape (lambda () (handler condition))))
        (lambda () (let ((result (thunk))) (lambda () result))))))))`);
control.set('%apply-tail', `(lambda (xs)
  (if (list? xs) (list-copy xs) (error "apply needs a final list" xs)))`);
control.set('%missing-list', '(lambda (f) (error "apply needs a final list" f))');
