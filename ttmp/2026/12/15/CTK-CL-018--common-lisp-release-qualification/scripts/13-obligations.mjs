// These identities are local. Never add them to the ANSI registry counts.
import assert from 'node:assert/strict';
import { Session, memoryFiles, native, printer } from '@go-go-golems/ctk-common-lisp';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

for (const engine of ['vm','native']) {
  const files=memoryFiles(memFS());
  const s=new Session().files(files), h=s.world.heap, p=printer(s.world);
  if (engine==='native') s.use(native(nativeWindow));
  const ids=new Set();
  function file(path,body) {
    const f=files.open([path],{input:false,output:true,exists:'SUPERSEDE',missing:'CREATE'});
    try { f.write(0,new TextEncoder().encode(body)); } finally { f.close(false); }
  }
  function check(id,source,expected) {
    const before=s.describe().native;
    const result=s.evaluate(source,id+'.lisp').map(v=>p.print(v));
    const now=s.describe().native;
    assert(!ids.has(id));
    ids.add(id);
    console.log('OBSERVE',JSON.stringify({engine,id,result,entries:now.entries-before.entries,
      invocations:now.invocations-before.invocations}));
    assert.deepEqual(result,expected,id);
    h.collect();
    h.verify();
  }
  try {
    check('place-once',`(let ((v (vector 3 5)) (n -1))
      (values (incf (aref v (incf n)) 7) n (aref v 0)))`, ['10','0','10']);

    check('index-policy',`(let ((v (vector 3 5)))
      (flet ((attempt (n) (handler-case (aref v n)
                         (type-error (e) (type-error-datum e)))))
        (values (attempt :bad) (attempt 2))))`,[':BAD','2']);

    const [held]=s.evaluate(`(defvar *held* (let ((n 3)) (lambda (i) (incf n i)))) *held*`);
    h.collect();
    assert(h.alive(held));
    check('held-closure',`(values (funcall *held* 4) (funcall *held* -1) (setq *held* nil))`,
      ['7','6','NIL']);
    assert(!h.alive(held));
    console.log('CLOSURE',engine,'released');

    check('values-after-cleanup',`(defvar *place* :outer)
      (let ((seen nil))
        (multiple-value-bind (a b c)
          (catch 'out
            (let ((*place* :inner))
              (unwind-protect (throw 'out (values 1 nil 3))
                (push *place* seen) (values :ignored))))
          (values a b c seen *place*)))`,['1','NIL','3','(:INNER)',':OUTER']);

    check('live-redefinition',`(defclass specimen () ((value :initform 5)))
      (defvar *old* (make-instance 'specimen))
      (defmethod inspect-specimen ((obj specimen))
        (values (slot-value obj 'value) (slot-value obj 'added)))
      (defmethod inspect-specimen :around ((obj specimen))
        (incf (slot-value obj 'value))
        (eval '(defclass specimen () ((added :initform 9) (value :initform 0))))
        (call-next-method))
      (inspect-specimen *old*)`,['6','9']);

    file('switch.lisp',`(defpackage :observation (:use :cl))
      (in-package :observation)
      (setq *readtable* (copy-readtable))
      (setq cl-user::*inside* (list (eq cl-user::*original* *readtable*) (package-name *package*)
                            (not (null *load-pathname*))))`);
    check('load-extent',`(defvar *original* *readtable*)
      (defvar *inside* nil)
      (let ((pkg *package*) (outer *load-pathname*))
        (load "/switch.lisp")
        (values *inside* (eq pkg *package*) (eq *original* *readtable*)
          (eq outer *load-pathname*)))`,['(NIL "OBSERVATION" T)','T','T','T']);

    file('initialize.lisp',`(defun initialized () (load-time-value (list (incf *starts*))))`);
    check('init-once',`(defvar *starts* 0)
      (load (compile-file "/initialize.lisp"))
      (values *starts* (initialized) (eq (initialized) (initialized)) *starts*)`,
      ['1','(1)','T','1']);

    check('live-restart',`(let ((events nil))
      (multiple-value-bind (a b)
        (restart-case
          (handler-bind ((simple-error (lambda (c)
                            (push (type-of c) events)
                            (invoke-restart 'resume-here 7))))
            (unwind-protect (error "adjust") (push :unwind events)))
          (resume-here (n) (push :restart events) (values n (+ n 1))))
        (values a b (nreverse events))))`,['7','8','(SIMPLE-ERROR :UNWIND :RESTART)']);

    const {native:stats}=s.describe();
    assert.equal(stats.invocations>0,engine==='native');
    console.log('OBLIGATIONS',process.arch,process.version,engine,ids.size,[...ids].join(','));
  } finally { s.close(); files.close(); }
}
