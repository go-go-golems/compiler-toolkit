import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World } from '../src/index.ts';

function fixture(t: test.TestContext, stress = false) {
  const w = new World(new Heap({ stress, verify: stress }));
  const s = new Session(w);
  t.after(() => s.close());
  const run = (form: string) => s.evaluate(form, 'printing.lisp');
  const check = (form: string, ...expected: string[]) => {
    const actual = run(form);
    assert.deepEqual(actual.map(x => w.heap.text(x)), expected, form);
  };
  return { run, check, w };
}

test('PRINT-OBJECT replacement, inherited methods, readable output and nested stream delegation', t => {
  const { run, check, w } = fixture(t);
  run(`(defclass label () ((payload :accessor payload :initarg :payload)))
       (defclass marked (label) ())
       (defvar *x* (make-instance 'marked :payload "X"))`);
  check("(prin1-to-string *x*)", '#<MARKED>');
  check(`(handler-case (write-to-string *x* :readably t)
          (print-not-readable (c) (if (eq *x* (print-not-readable-object c)) "right" "wrong")))`, 'right');
  run(`(defmethod print-object ((o label) s)
          (format s "[~W]" (payload o)) (values :not-the-object 2))
       (defmethod print-object :around ((o marked) s)
          (write-string "!" s) (call-next-method) (write-string "!" s))`);
  w.heap.collect();
  check(`(values (prin1-to-string *x*) (princ-to-string *x*) (write-to-string *x* :readably t)
          (with-output-to-string (out) (when (eq *x* (write *x* :stream out)) (write-string "ok" out))))`,
      '!["X"]!', '![X]!', '!["X"]!', '!["X"]!ok');
  run(`(defmethod print-object ((o label) s) (call-next-method))`);
  check("(prin1-to-string *x*)", '!#<MARKED>!');
});

test('pretty selection precedes ordinary methods, and its fallback keeps children dispatchable', t => {
  const { run, check } = fixture(t);
  run(`(defstruct point n)
       (defclass item () ())
       (defvar *x* (make-point :n (make-instance 'item)))
       (defmethod print-object ((o point) s) (write-string "point=" s) (call-next-method))
       (defmethod print-object ((o item) s) (write-string "item" s))
       (defparameter *table* (copy-pprint-dispatch nil))
       (set-pprint-dispatch 'point (lambda (s obj) (write-string "pretty=" s) (print-object obj s)) 5 *table*)`);
  check(`(values (write-to-string *x* :pretty nil :pprint-dispatch *table*)
          (write-to-string *x* :pretty t :pprint-dispatch *table*)
          (with-output-to-string (s) (funcall (pprint-dispatch *x* nil) s *x*)))`,
      'point=#S(POINT :N item)', 'pretty=point=#S(POINT :N item)', 'point=#S(POINT :N item)');
});

test('custom slot graphs label repeated output once and preserve print-level', t => {
  const { run, check, w } = fixture(t, true);
  run(`(defclass node () ((links :accessor links :initarg :links)))
       (defvar *hits* 0)
       (defmethod print-object ((o node) s)
         (incf *hits*) (write-string "<" s)
         (dolist (child (links o)) (write child :stream s))
         (write-string ">" s))
       (defvar *x* (make-instance 'node :links nil))
       (defvar *y* (make-instance 'node :links (list *x*)))
       (setf (links *x*) (list *y*))`);
  check(`(values (write-to-string *x* :circle t)
                 (write-to-string *x* :circle t :pretty t)
                 (write-to-string *x* :level 2)
                 (princ-to-string *hits*))`,
      '#1=<<#1#>>', '#1=<<#1#>>', '<<#>>', '6');
  run("(setf (links *x*) (let ((a (list :ok))) (list a a)))");
  check("(write-to-string *x* :circle t)", '<#1=(:OK)#1#>');
  run("(let ((outer (list *x*))) (setf (links *x*) (list outer)))");
  check("(write-to-string (first (links *x*)) :circle t)", '#1=(<#1#>)');
  w.heap.verify();
});

test('work waiting on the printer stack remains traced after a callback cuts the original list', t => {
  const { run, check, w } = fixture(t, true);
  run(`(defclass cut () ())
       (defvar *source* (list (make-instance 'cut) (list :still :live)))
       (defmethod print-object ((o cut) s)
         (setf (cdr *source*) nil)
         (write-string (copy-seq "cut") s))`);
  check("(prin1-to-string *source*)", '(cut (:STILL :LIVE))');
  w.heap.verify();
});

test('condition reports use the supplied destination with a generic override and default delegation', t => {
  const { run, check } = fixture(t);
  run(`(defvar *target* nil)
       (define-condition signal-test (warning) ()
        (:report (lambda (o s) (write-string (if (eq s *target*) "same" "another") s))))
       (defmethod print-object :around ((o signal-test) s)
         (write-string "[" s) (call-next-method) (write-string "]" s))
       (defvar *c* (make-condition 'signal-test))`);
  check(`(values (with-output-to-string (s) (let ((*target* s)) (princ *c* s)))
                 (prin1-to-string *c*)
                 (with-output-to-string (*error-output*)
                   (let ((*target* *error-output*)) (warn *c*))))`,
      '[same]', '[#<SIGNAL-TEST>]', 'WARNING: [same]\n');
});

test('DESCRIBE dispatches to user methods, ignores values and bounds recursion on the same stream', t => {
  const { run, check } = fixture(t);
  run(`(defclass node () ((child :accessor child)))
       (defvar *x* (make-instance 'node))`);
  check('(with-output-to-string (s) (describe *x* s))', '#<NODE>  [NODE]\n  CHILD = <unbound>\n');
  run(`(defmethod describe-object ((o node) s)
         (write-line "node" s) (describe (child o) s) (values 1 2 3))
       (setf (child *x*) (make-instance 'node) (child (child *x*)) *x*)`);
  check(`(values (with-output-to-string (*standard-output*) (when (multiple-value-list (describe *x*)) (error "values")))
                 (with-output-to-string (s) (let ((*print-level* 1)) (describe *x* s))))`,
        'node\n  node\n    #<circular>\n', 'node\n  #\n');
});

test('writes to an independent destination start new labels and escaping a printer restores the graph', t => {
  const { run, check } = fixture(t);
  run(`(defclass pair-view () ((part :accessor part :initarg :part)))
       (defvar *item* (make-instance 'pair-view :part (list :x)))
       (defvar *other* nil)
       (defmethod print-object ((o pair-view) s)
         (let ((child (part o)))
           (write child :stream s) (write-string "/" s)
           (setf *other* (write-to-string (list child child) :circle t))
           (format s "~S" child)))
       (defclass escaping-view () ())
       (defmethod print-object ((o escaping-view) s) (throw 'done nil))`);
  check(`(values (write-to-string *item* :circle t :pretty t) *other*
           (with-output-to-string (s)
             (catch 'done (write (make-instance 'escaping-view) :stream s :circle t))
             (write *item* :stream s :circle t)))`, '#1=(:X)/#1#', '(#1=(:X) #1#)', '#1=(:X)/#1#');
});

test('DESCRIBE selects stream designators without requesting input or returning a packet', t => {
  const { check } = fixture(t);
  check(`(let* ((*standard-output* (make-string-output-stream))
                 (input (make-string-input-stream "q"))
                 (out (make-string-output-stream))
                 (*terminal-io* (make-two-way-stream input out)))
            (describe 7 t)
            (describe 8 nil)
            (describe 9)
            (values (get-output-stream-string out)
                    (get-output-stream-string *standard-output*)
                    (read-line input)))`, '7  [FIXNUM]\n', '8  [FIXNUM]\n9  [FIXNUM]\n', 'q');
});

test('field widths and mixed pretty settings preserve circular references through a live stream', t => {
  const { run, check } = fixture(t);
  run(`(defclass recursive () ((control :initarg :control :reader render-control)))
  (defvar *drawing* nil)
  (defmethod print-object ((o recursive) stream)
    (if *drawing* (write-string "detached" stream)
        (let ((*drawing* t)) (format stream (render-control o) o))) o)
  (defvar *persistent-list* (list :x))
  (defclass in-field () ())
  (defmethod print-object ((o in-field) s)
    (format s "<~10S>/~W" *persistent-list* *persistent-list*) o)
  (defclass alternating () ())
  (defmethod print-object ((o alternating) s)
    (let ((child (list :x)))
      (write-string "begin/" s)
      (write child :stream s :pretty (not *print-pretty*))
      (write-string "/" s)
      (write child :stream s)) o)`);
  check(`(values (write-to-string (make-instance 'recursive :control "<~7S>") :circle t)
                 (write-to-string (make-instance 'recursive :control "<~5D>") :circle t :pretty t)
                 (write-to-string (make-instance 'alternating) :circle t :pretty nil)
                 (write-to-string (make-instance 'alternating) :circle t :pretty t))`,
      '#1=<#1#    >', '#1=<#1#>', 'begin/#1=(:X)/#1#', 'begin/#1=(:X)/#1#');
  check("(write-to-string (make-instance 'in-field) :circle t)", '<#1=(:X)   >/#1#');
  run(`(defvar *table* (copy-pprint-dispatch nil))
       (set-pprint-dispatch 'cons (lambda (s x) (format s "(~W)" x)) 1 *table*)`);
  check(`(write-to-string (list 1) :circle t :pretty t :pprint-dispatch *table*)`, '#1=(#1#)');
});

test('pprint table errors describe the accepted tables and NIL defaults in the active world', t => {
  const { run, w } = fixture(t, true);
  const answers = run(`
    (let ((table (copy-pprint-dispatch nil)) (wrong (copy-readtable nil)))
      (flet ((check (thunk defaultp)
               (handler-case (funcall thunk)
                 (type-error (c)
                   (let ((expected (type-error-expected-type c)))
                     (and (eq wrong (type-error-datum c)) (not (typep wrong expected))
                          (typep table expected) (eq (typep nil expected) defaultp)))))))
        (values (check (lambda () (copy-pprint-dispatch wrong)) t)
                (check (lambda () (pprint-dispatch 0 wrong)) t)
                (check (lambda () (set-pprint-dispatch 'number nil 0 wrong)) nil)
                (not (eq (copy-pprint-dispatch table) table)))))`);
  assert.deepEqual(answers, [w.t, w.t, w.t, w.t]);
});

test('readable symbols resolve with the standard readtable across case modes and package prefixes', t => {
  const { run, check, w } = fixture(t);
  // The package and the symbols have separate escaping requirements.
  const answers = run(`
    (let ((pkg (make-package "Case.Test")) (*readtable* (copy-readtable nil)))
      (loop for mode in '(:upcase :downcase :preserve :invert) always
        (progn
          (setf (readtable-case *readtable*) mode)
          (loop for letter in '(:upcase :downcase :capitalize) always
            (loop for name in '("a" "UPPER" "MiXeD" "0XE" "1e2" "a.b" "|" "\\\\") always
              (let* ((symbol (intern name pkg))
                     (text (write-to-string symbol :readably t :case letter :escape nil))
                     (*readtable* (copy-readtable nil)))
                (eq symbol (read-from-string text))))))))`);
  assert.deepEqual(answers, [w.t]);
  check(`(let ((*readtable* (copy-readtable nil)))
           (setf (readtable-case *readtable*) :invert)
           (values (write-to-string :|a| :readably nil)
                   (write-to-string :|a| :readably t)))`, ':A', ':|a|');
});

test('a real pprint priority is required before inserting or replacing an entry', t => {
  const { run, w } = fixture(t);
  const result = run(`
    (let* ((table (copy-pprint-dispatch nil))
           (*print-pprint-dispatch* table)
           (valid (lambda (stream value) (write-string "right" stream))))
      (flet ((reject (priority)
               (handler-case (set-pprint-dispatch t 'identity priority)
                 (type-error (c) (and (eq (type-error-expected-type c) 'real)
                                      (eql (type-error-datum c) priority))))))
        (values (reject nil)
                (not (nth-value 1 (pprint-dispatch 'first)))
                (progn (set-pprint-dispatch t valid 1/3) (reject #c(1 1)))
                (string= "right" (write-to-string 1 :pretty t))
                (progn (set-pprint-dispatch 'integer 'identity 0.25)
                       (eq valid (pprint-dispatch 1))))))`);
  assert.deepEqual(result, [w.t, w.t, w.t, w.t, w.t]);
});

test('pretty mode conditions describe the keyword choices even outside a logical block', t => {
  const { run, w } = fixture(t);
  assert.deepEqual(run(`
    (flet ((check (thunk right wrong)
             (handler-case (funcall thunk)
               (type-error (c)
                 (let ((expected (type-error-expected-type c)))
                   (and (eq :invalid (type-error-datum c))
                        (typep right expected) (not (typep wrong expected))))))))
      (values (check (lambda () (pprint-newline :invalid)) :fill :line)
              (check (lambda () (pprint-indent :invalid 1)) :current :fill)
              (check (lambda () (pprint-tab :invalid 2 1)) :section :current)))`), [w.t, w.t, w.t]);
});

test('unreadable delimiters count absent forms, and structure names preserve their package', t => {
  const { run, check } = fixture(t);
  run('(defstruct tagged title) (defparameter *record* (make-tagged :title "contents"))');
  check(`(let ((*package* (find-package "KEYWORD")))
           (write-to-string *record* :readably nil :escape nil))`, '#S(COMMON-LISP-USER::TAGGED :TITLE contents)');
  check(`
    (flet ((render (with-type with-identity)
             (with-output-to-string (s)
               (print-unreadable-object (42 s :type with-type :identity with-identity)))))
      (let* ((both (render t t)) (identity (render nil t))
             (with-form (with-output-to-string (s)
                          (print-unreadable-object (42 s :type t :identity t) nil))))
        (values (render t nil) (render nil nil) (subseq identity 0 3)
                (if (and (string= both (concatenate 'string "#<FIXNUM" (subseq identity 2)))
                         (string= with-form (concatenate 'string "#<FIXNUM " (subseq identity 2))))
                    "ok" "bad"))))`, '#<FIXNUM >', '#<>', '#< ', 'ok');
});
