import { Session, printer } from '@go-go-golems/ctk-common-lisp';
const s = new Session();
const show = printer(s.world);
try {
  for (const input of [
    "(block done (handler-bind ((warning (lambda (c) (return-from done t)))) (eval (list 'let nil (list 'declare (list (gensym))) nil))))",
    `(define-condition ctk::notice (simple-warning style-warning) ())
      (let (seen)
        (handler-bind ((style-warning (lambda (c)
                         (setf seen (list (typep c 'simple-warning)
                                          (simple-condition-format-arguments c)))
                         (muffle-warning c))))
          (warn 'ctk::notice :format-control "Unknown ~S" :format-arguments '(tag)))
        seen)`,
  ]) console.log('OBSERVED',s.evaluate(input).map(x=>show.print(x)));
} finally { s.close(); }
