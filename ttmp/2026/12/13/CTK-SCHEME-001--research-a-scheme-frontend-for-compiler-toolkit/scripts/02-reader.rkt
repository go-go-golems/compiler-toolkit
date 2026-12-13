#lang racket/base
(require json racket/port)
; This trusted fixture contains only proper lists, symbols and exact integers.
; Use a host reader to keep this study focused on control rather than syntax.
(define (datum d)
  (cond [(list? d) (map datum d)]
        [(exact-integer? d) d]
        [(symbol? d) (symbol->string d)]
        [else (error "outside the ticket reader's domain" d)]))
(write-json (for/list ([d (in-port read)]) (datum d)))
