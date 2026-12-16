// Exercise the language surface on a new program, independent of the timing input.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { Heap, Session, World } from '@go-go-golems/ctk-common-lisp';

const prologue = `
  (defclass ret-base () ((visits :initform 0 :allocation :class)))
  (defclass ret-left (ret-base) ())
  (defclass ret-right (ret-base) ())
  (defclass ret-active (ret-left ret-right) ())
  (defclass ret-child (ret-active) ())
  (defclass ret-other (ret-left) ())
  (defparameter *target* (make-instance 'ret-child))
  (defparameter *peer* (make-instance 'ret-left))
  (defparameter *actions* nil)
  (defgeneric ret-visit (x tag))
  (defmethod ret-visit :around ((x ret-base) tag)
    (push :enter *actions*)
    (multiple-value-prog1 (call-next-method) (push :leave *actions*)))
  (defmethod ret-visit :before ((x ret-base) tag)
    (incf (slot-value x 'visits))
    (push :before *actions*))
  (defmethod ret-visit :after ((x ret-base) tag) (push :after *actions*))
  (defmethod ret-visit ((x ret-base) tag)
    (push :base *actions*) (values :base tag))
  (defmethod ret-visit ((x ret-left) tag)
    (push :left *actions*) (values :left tag))
  (defmethod ret-visit ((x ret-right) tag)
    (push :right *actions*) (values :right tag))
  (defmethod ret-visit ((x ret-child) (tag (eql :raw)))
    (push :raw *actions*) (values :exact tag))
  (defmethod ret-visit ((x ret-child) (tag (eql :outer)))
    (push :callback *actions*)
    (change-class *peer* 'ret-right)
    (let ((nested (multiple-value-list (ret-visit *peer* :nested))))
      (values nested (multiple-value-list (call-next-method)))))
  (defun ret-check (key)
    (let ((*actions* nil) (*print-pretty* nil))
      (let ((packet (multiple-value-list (ret-visit *target* key))))
        (write-line (write-to-string
          (list packet (reverse *actions*) (slot-value *target* 'visits)
                (slot-value *peer* 'visits)))))))
`;

const steps = [
  '(ret-check :other)', '(ret-check :raw)', '(ret-check :other)',
  "(defclass ret-other (ret-right) ()) (ret-check :raw)",
  '(defmethod ret-visit ((x ret-left) tag) (push :updated *actions*) (values :updated tag)) (ret-check :other)',
  '(ret-check :outer)',
  "(defclass ret-active (ret-right ret-left) ()) (ret-check :other)",
  "(defclass ret-child (ret-active) ((extra :initform 31))) (ret-check :outer)",
  "(ret-check :raw)", "(ret-check :other)",
];
const expected = execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'],
  { encoding: 'utf8', input: [prologue, ...steps].join('\n') });
assert.equal(expected.trimEnd().split('\n').length, steps.length);
console.log('SBCL', expected);
const clients = ['direct', 'last', 'two'].map(mode => {
  const out = [];
  const session = new Session(new World(new Heap({ verify: true, stress: true }))).output(chunk => out.push(chunk));
  session.dispatch().policy(mode);
  return { out, session, mode };
});
try {
  for (const { session } of clients) session.evaluate(prologue);
  // Advance the sessions independently. The first world's revision must
  // not affect either of the other two with identically spelled class names.
  for (const [i, step] of steps.entries()) {
    for (const { session } of i % 2 ? clients : clients.slice().reverse()) {
      session.evaluate(step);
      session.world.heap.collect();
    }
  }
  for (const { session, out, mode } of clients) {
    assert.equal(out.join(''), expected, mode);
    console.log(mode, session.dispatch().describe());
  }
} finally { for (const { session } of clients) session.close(); }
