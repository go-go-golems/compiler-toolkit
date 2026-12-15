import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function run(source: string, stress = true) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  try {
    const display = printer(session.world);
    return session.evaluate(source, 'library-lists.lisp').map(x => display.print(x));
  } finally { session.close(); }
}

test('TREE-EQUAL compares every occurrence of each leaf and preserves test direction', () => {
  assert.deepEqual(run(`
    (let* ((count 0) (a (cons 1 2)) (b (cons a a)))
      (values (tree-equal b b :test (lambda (x y) (incf count) (equal (list x) (list y))))
              count
              (tree-equal b b :test (constantly nil))
              (tree-equal '(1 . 2) '(2 . 3) :test-not #'>=)
              (tree-equal "a" (copy-seq "a") :test #'equal)
              (tree-equal b a :test (constantly t))
              (catch :stop (tree-equal b b :test (lambda (x y) (throw :stop (+ x y)))))
              (handler-case (tree-equal a a :test #'eq :test-not #'eq)
                (program-error () :invalid))))`), ['T', '4', 'NIL', 'T', 'T', 'NIL', '2', ':INVALID']);
});

test('a cut preserves the original suffix, copies the prefix and respects a dotted terminator', () => {
  assert.deepEqual(run(`
    (let* ((z (list 4)) (items (cons z (list* 2 3 :end)))
           (tail (last items 2)) (prefix (ldiff items tail)))
      (values (eq tail (cdr items)) (eq (car prefix) z) (eq prefix items)
              (tailp tail items) (tailp (copy-list tail) items) (tailp :end items)
              (ldiff items (copy-list tail)) (butlast items) (last items 0) (butlast items 0)
              (eq (last items (ash 1 100)) items) (nbutlast items (ash 1 100))
              (eq (nbutlast items 2) items) items tail))`),
  ['T', 'T', 'NIL', 'T', 'NIL', 'T', '((4) 2 3 . :END)', '((4) 2)', ':END',
    '((4) 2 3 . :END)', 'T', 'NIL', 'T', '((4))', '(2 3 . :END)']);
});

test('REVAPPEND and NRECONC retain their tail and COPY-ALIST is shallow', () => {
  assert.deepEqual(run(`
    (let* ((tail (list :x)) (items (list 1 2 3))
           (a (revappend items tail)) (first items) (b (nreconc items tail))
           (old (list nil (cons :old tail))) (copy (copy-alist old))
           (result (pairlis '(a b) '(4 5) old)))
      (values a b (eq (cdddr a) tail) (eq (cdddr b) tail) (eq (cdr first) tail)
              (eq copy old) (car copy) (eq (second copy) (second old))
              (eq (cdr (second copy)) tail)
              (eq (cddr result) old) (assoc 'a result) (assoc 'b result)))`),
  ['(3 2 1 :X)', '(3 2 1 :X)', 'T', 'T', 'T', 'NIL', 'NIL', 'NIL', 'T', 'T', '(A . 4)', '(B . 5)']);
});

test('a tail inside a cycle is reached by identity', () => {
  assert.deepEqual(run(`
    (let* ((xs (list 1 2 3)) (tail (cddr xs)))
      (rplacd tail (cdr xs))
      (values (tailp tail xs) (ldiff xs tail)))`), ['T', '(1 2)']);
});

test('list domain failures are Lisp conditions', () => {
  assert.deepEqual(run(`
    (values (handler-case (last '(1) -1) (type-error () :count))
            (handler-case (butlast :x 0) (type-error () :list))
            (handler-case (ldiff :x :x) (type-error () :object))
            (handler-case (nreconc (cons 1 2) nil) (type-error () :dotted))
            (handler-case (copy-alist '((a . b) . c)) (type-error () :alist))
            (handler-case (subst 1 2 3 :test #'eql :test-not #'eql) (program-error () :test))
            (handler-case (subst-if :x #'identity nil :test #'eql) (program-error () :keyword)))`),
  [':COUNT', ':LIST', ':OBJECT', ':DOTTED', ':ALIST', ':TEST', ':KEYWORD']);
});

test('replacements stop at a match, preserve unchanged subtrees and admit NIL as a new value', () => {
  assert.deepEqual(run(`
    (let* ((visits nil) (shared (cons :left :right)) (root (cons shared (list 2)))
           (copy (subst 4 2 root))
           (pruned (subst-if (list :new) (lambda (x) (push x visits) (eq x root)) root)))
      (values (length visits) pruned (eq (car copy) shared) (eq root copy) copy
              (eq (sublis nil root) root)
              (eq root (nsubst-if 3 #'numberp root)) (copy-tree root)
              (eq root (nsublis '((3 . nil) (3 . :ignored)) root)) root
              (nsubst-if-not :all #'atom root)
              (catch :stop (subst :new :old root :key (lambda (x) (throw :stop (list (consp x))))))
              (subst-if-not nil #'consp '(a . b))))`),
  ['1', '(:NEW)', 'T', 'NIL', '((:LEFT . :RIGHT) 4)', 'T', 'T', '((:LEFT . :RIGHT) 3)',
    'T', '((:LEFT . :RIGHT) NIL)', ':ALL', '(T)', '(NIL)']);
});

test('tree matching and rewriting survive the measured recursive host overflow depth', () => {
  // CTK-CL-014D sources/30-probe-log.txt, first failing depth while doubling.
  const depth = 65536;
  assert.deepEqual(run(`
    (let ((a 1) (b 2))
      (dotimes (i ${depth}) (setq a (cons a nil) b (cons b nil)))
      (values (tree-equal (subst 2 1 a) b)
              (tree-equal a b)))`, false), ['T', 'NIL']);
});

test('STRING-TRIM and directional forms use active lengths and scalar indices', () => {
  assert.deepEqual(run(String.raw`
    (let* ((s (copy-seq "z🚀a🚀🚀q"))
           (input (make-array 5 :element-type 'character :displaced-to s
                             :displaced-index-offset 1 :fill-pointer 4))
           (bag (make-array 2 :fill-pointer 1 :initial-contents '(#\🚀 #\a))))
      (values (string-trim bag input)
              (string-left-trim '(#\🚀) input)
              (string-right-trim "🚀" input)
              (string-trim nil input)
              (string-trim "A" 'aba) (string-trim "🚀" #\🚀)
              (string-trim (make-array 0 :element-type nil) "a")
              (handler-case (string-trim '(1) s) (type-error () :bag))
              (handler-case (string-trim nil 7) (type-error () :designator)) s))`),
  ['"a"', '"a🚀🚀"', '"🚀a"', '"🚀a🚀🚀"', '"B"', '""', '"a"', ':BAG', ':DESIGNATOR', '"z🚀a🚀🚀q"']);
});

test('ECASE distinguishes empty selectors and literal keys and reports all choices in order', () => {
  assert.deepEqual(run(`
    (let ((n 0))
      (values (multiple-value-list (ecase (progn (incf n) nil)
                (nil :never) ((nil) (values :yes 2))))
              n (ecase t (t :ok)) (ecase 'otherwise (otherwise :ok))
              (ecase 7 ((6 7) :first) (7 :second))
              (handler-case (ecase :bad ((a b) 1) ((nil) 2) (:c 3))
                (type-error (c) (list (type-error-datum c) (type-error-expected-type c))))))`),
  ['(:YES 2)', '1', ':OK', ':OK', ':FIRST', '(:BAD (MEMBER A B NIL :C))']);
});

test('CCASE retries through the same generalized place and returns all selected values', () => {
  assert.deepEqual(run(`
    (defvar *reads* 0)
    (defvar *writes* 0)
    (defun slot-key (x) (incf *reads*) (car x))
    (defun (setf slot-key) (new x) (incf *writes*) (setf (car x) new))
    (let ((box (list :wrong)) (n 0) (errors nil))
      (values (multiple-value-list
               (handler-bind ((type-error
                                (lambda (c)
                                  (push (type-error-datum c) errors)
                                  (store-value (if (cdr errors) :ok :retry) c))))
                 (ccase (slot-key (progn (incf n) box))
                   ((:ok :yes) (values :right 2)))))
              box n *reads* *writes* errors))`),
  ['(:RIGHT 2)', '(:OK)', '1', '1', '2', '(:RETRY :WRONG)']);
});
