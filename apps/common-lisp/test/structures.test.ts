import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(t: test.TestContext, stress = false) {
  const world = new World(new Heap({ stress, verify: stress }));
  const session = new Session(world), show = printer(world);
  t.after(() => session.close());
  const run = (source: string) => session.evaluate(source, 'structures.lisp');
  const check = (source: string, ...expected: string[]) => {
    assert.deepEqual(run(source).map(value => show.print(value)), expected, source);
  };
  return { world, session, run, check };
}

test('ordinary readers, writers, type ancestry and shallow copies preserve the actual layout', t => {
  const { check, run } = fixture(t);
  run(`(defstruct point "Cartesian." (x 0 :type integer) (y 1 :read-only t))
       (defstruct (child (:include point (x 7 :type (integer 1 9)))) z)
       (defvar *p* (make-child :z (list 3)))`);
  check("(values (documentation 'point 'structure) (documentation 'point 'type))", '"Cartesian."', '"Cartesian."');
  check("(subtypep 'child 'point)", 'T', 'T');
  check("(values (typep *p* 'structure-object) (type-of *p*) (point-p *p*) (child-p (make-point)))", 'T', 'CHILD', 'T', 'NIL');
  check("(values (incf (point-x *p*)) (child-x *p*) (fboundp '(setf child-y)))", '8', '8', 'NIL');
  check("(handler-case (setf (point-x *p*) 12) (type-error (e) (type-error-datum e)))", '12');
  check(`(let ((p (copy-point *p*)))
          (values (type-of p) (eq p *p*) (eq (child-z p) (child-z *p*)) (point-x (copy-structure p))))`,
        'CHILD', 'NIL', 'T', '8');
  check("(handler-case (copy-structure '(a)) (type-error () :invalid))", ':INVALID');
});

test('keyword defaults capture definition scope and call-time specials under collection', t => {
  const { check, world, run } = fixture(t, true);
  run(`(defvar *scale* 1)
       (let ((count 0))
         (defstruct (batch (:constructor new-batch) (:constructor fresh-batch))
           (x (list *scale* (incf count))) (y (list *scale* count))))`);
  world.heap.collect();
  check(`(let ((*scale* 2))
           (values (batch-x (new-batch :x nil)) (batch-x (fresh-batch)) (batch-y (new-batch :x nil))))`,
        'NIL', '(2 1)', '(2 1)');
  check("(batch-x (new-batch :x 9 :x 12))", '9');
  check("(batch-x (new-batch))", '(1 2)');
  world.heap.verify();
});

test('BOA defaults use the lexical definition, and bare AUX suppresses the slot initializer', t => {
  const { check, run } = fixture(t);
  run(`(defvar *hits* 0)
       (let ((a 8))
         (defstruct (sample (:constructor supply (a &optional b (c (+ a b)) &key ((:alt d)) &aux e (f (+ b c)))))
           a (b a) c (d 7) (e (incf *hits*)) f))`);
  check(`(let ((s (supply 2))) (values (sample-b s) (sample-c s) (sample-d s) (sample-f s) *hits*))`,
    '8', '10', '7', '18', '0');
  check("(sample-d (supply 1 2 3 :alt nil))", 'NIL');
  check("(fboundp 'make-sample)", 'NIL');
});

test('typed representations retain inherited prefixes, markers and specialized storage', t => {
  const { check, run } = fixture(t);
  for (const kind of ['list', 'vector']) {
    const id = 'row-' + kind, child = 'row2-' + kind;
    run(`(defstruct (${id} (:type ${kind}) :named (:initial-offset 2)) x)
         (defstruct (${child} (:type ${kind}) (:include ${id}) :named (:initial-offset 1)) y)`);
    check(`(let ((p (make-${child} :x 3 :y 5)))
              (incf (${id}-x p))
              (values (${child}-x p) (${child}-y p) (${id}-p p) (${child}-p (copy-${id} p))
                      (elt p 2) (elt p 5) (length p)))`,
          '4', '5', 'T', 'T', id.toUpperCase(), child.toUpperCase(), '7');
    check(`(let ((p (make-${child}))) (setf (elt p 2) nil) (${child}-p p))`, 'NIL');
    check(`(${id}-p (${kind} nil nil '${id}))`, 'NIL');
  }
  run(`(defstruct (mask (:type (vector bit))) (x 0) (y 1))
       (defstruct (initials (:type (vector character))) (x #\\A) (y #\\B))`);
  check('(let ((p (make-mask))) (setf (mask-x p) 1) (values p (fboundp (quote mask-p))))', '#*11', 'NIL');
  check('(make-initials)', '"AB"');
});

test('declaration options control prefixes, writers, copiers and constructors', t => {
  const { check, run } = fixture(t);
  run(`(defstruct (payload (:conc-name) (:constructor nil) (:predicate nil) (:copier nil)) info)
       (defstruct (envelope (:include payload) (:conc-name "GET-") (:copier clone) (:predicate envelope?)) sender)`);
  check(`(let ((x (make-envelope :info 5))) (setf (info x) 10)
            (values (get-info x) (envelope? (clone x))
                    (fboundp 'make-payload) (fboundp 'payload-p) (fboundp 'copy-payload)))`,
        '10', 'T', 'NIL', 'NIL', 'NIL');
});
