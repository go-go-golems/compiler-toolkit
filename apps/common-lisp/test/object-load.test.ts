import assert from 'node:assert/strict';
import test from 'node:test';
import { CompiledFile, Heap, Session, World, printer, type Word } from '../src/index.ts';

function setup(t: test.TestContext, stress = false) {
  const world = new World(new Heap({ stress, verify: true }));
  const session = new Session(world);
  t.after(() => session.close());
  const print = printer(world);
  const values = (packet: readonly Word[]) => packet.map(x => print.print(x));
  return { session, world, values, run: (text: string) => values(session.evaluate(text)) };
}

test('a file reconstructs aliases, cyclic receivers and classes once in each load', t => {
  const compiler = setup(t, true);
  const file = compiler.session.compile(`
    (eval-when (:compile-toplevel :load-toplevel :execute)
      (defparameter *constructed* 0)
      (defclass node ()
        ((id :initarg :id :initform (incf *constructed*) :reader node-id)
         (links :accessor links)
         (missing))))
    (eval-when (:compile-toplevel)
      (defparameter *saved* 0)
      (defmethod make-load-form ((n node) &optional env)
        (unless (eql (macroexpand-1 '(marker) env) :in-scope)
          (error "missing compiler environment"))
        (incf *saved*)
        (make-load-form-saving-slots n :environment env))
      (defparameter *a* (make-instance 'node :id 1))
      (defparameter *b* (make-instance 'node :id 2))
      (setf (links *a*) (vector *b* *b* *a* (list *b*))
            (links *b*) (vector *a* *b*)))
    (defmacro original () (list 'quote *a*))
    (defmacro its-class () (list 'quote (class-of *a*)))
    (macrolet ((marker () :in-scope))
      (defparameter *root* (original)))
    (defun again () (original))
    (let* ((a *root*) (edges (links a)) (b (aref edges 0)))
      (values (eq a (again)) (eq (class-of a) (its-class))
              (eq a (aref (links b) 0)) (eq b (aref edges 1))
              (eq a (aref edges 2)) (eq b (car (aref edges 3)))
              (node-id a) (node-id b) (slot-boundp a 'missing) *constructed*))`, 'node-graph.lisp');
  assert.deepEqual(compiler.run('*saved*'), ['2']);
  compiler.session.close();
  compiler.world.heap.collect();
  for (const stress of [false, true]) {
    const { session, world, values, run } = setup(t, stress);
    const unit = stress ? CompiledFile.decode(file.encode()) : file;
    const load = () => assert.deepEqual(values(session.load(unit)),
      ['T', 'T', 'T', 'T', 'T', 'T', '1', '2', 'NIL', '0']);
    load();
    session.evaluate('(defparameter *before* *root*) (setf (slot-value *before* \'id) 44)');
    world.heap.collect();
    load();
    assert.deepEqual(run('(values (eq *before* *root*) (node-id *before*) (node-id *root*))'), ['NIL', '44', '1']);
    world.heap.verify();
  }
});

test('a creator sees initialized objects through data and can use a nested load-time value', t => {
  const { session } = setup(t);
  const file = session.compile(`
    (defparameter *events* nil)
    (eval-when (:compile-toplevel :load-toplevel)
      (defclass leaf () ((x :initarg :x :reader leaf-x)))
      (defclass summary () ((payload :initarg :payload :reader payload))))
    (eval-when (:compile-toplevel)
      (defmethod make-load-form ((child leaf) &optional env)
        (multiple-value-bind (create fill) (make-load-form-saving-slots child :environment env)
          (values (list 'progn '(push :create *events*) create)
                  (list 'progn fill '(push :initialized *events*)))))
      (defmethod make-load-form ((parent summary) &optional env)
        (declare (ignore env))
        (list 'progn '(push :summary *events*)
              (list '+ (list 'leaf-x (list 'car (list 'quote (payload parent))))
                    '(load-time-value (progn (push :site *events*) 10)))))
      (defparameter *source* (make-instance 'summary :payload (list (make-instance 'leaf :x 32)))))
    (defmacro total () (list 'quote *source*))
    (defparameter *value* (total))
    (values *value* (position :initialized *events*) (position :create *events*)
            (position :summary *events*) (count :site *events*))`);
  const target = setup(t, true);
  const [answer, fill, create, summary, sites] = target.values(target.session.load(file));
  assert.equal(answer, '42');
  assert(+create > +fill && +fill > +summary);
  assert.equal(sites, '1');
});

test('a custom structure method takes priority over the compact layout and can share ordinary structures', t => {
  const { session } = setup(t);
  session.evaluate(`
    (defstruct item (n 5))
    (defstruct holder inner)
    (defmethod make-load-form ((item item) &optional env)
      (declare (ignore env))
      (list 'make-item :n (+ 1 (item-n item))))
    (defparameter *source* (make-holder :inner (make-item :n 11)))
    (defmacro box () (list 'quote *source*))
    (defmacro contents () (list 'quote (holder-inner *source*)))`);
  const file = session.compile(`
    (defstruct item (n 5)) (defstruct holder inner)
    (defparameter *target* (box))
    (values (eq (contents) (holder-inner *target*)) (item-n (contents)))`);
  const target = setup(t, true);
  assert.deepEqual(target.values(target.session.load(file)), ['T', '12']);
});

test('direct and data-mediated cycles of creation forms are identified at compilation', t => {
  const { session, run } = setup(t);
  session.evaluate(`
    (defclass link () ((to :accessor edge)))
    (defmethod make-load-form ((x link) &optional env)
      (declare (ignore env))
      (list 'quote (edge x)))
    (defparameter *x* (make-instance 'link))
    (defparameter *y* (make-instance 'link))
    (defmacro root () (list 'quote *x*))
    (setf (edge *x*) *x*)`);
  assert.throws(() => session.compile('(root)'), /circular creation forms/);
  session.evaluate('(setf (edge *x*) (list *y*) (edge *y*) (vector *x*))');
  assert.throws(() => session.compile('(root)'), /circular creation forms/);
  session.evaluate("(setf (edge *x*) 3)");
  session.load(session.compile('(defparameter *v* (root))'));
  assert.deepEqual(run('*v*'), ['3']);
});
