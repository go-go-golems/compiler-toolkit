import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer, restore } from '../src/index.ts';

function gray(stress = false) {
  const s = new Session(new World(new Heap({ stress, verify: true })));
  const p = printer(s.world);
  const run = (text: string) => s.evaluate(text).map(x => p.print(x));
  return { s, run };
}

test('REQUIRE installs Gray classes and generic stream properties once in the calling world', t => {
  const { s, run } = gray();
  t.after(() => s.close());
  s.platform().modules(key => { throw Error('unexpected module request ' + key); });
  assert.deepEqual(run("(values (find-package :ctk.gray) (typep #'close 'generic-function))"), ['NIL','T']);
  assert.deepEqual(run(`(require :ctk-gray)
    (defparameter *first* (find-class 'ctk.gray:fundamental-stream))
    (require :ctk-gray)
    (let ((s (make-instance 'ctk.gray:fundamental-character-input-stream)))
      (values (eq *first* (find-class 'ctk.gray:fundamental-stream))
        (typep s 'stream) (open-stream-p s) (input-stream-p s) (output-stream-p s)
        (stream-element-type s) (close s) (open-stream-p s)))`),
  ['T','T','T','T','NIL','CHARACTER','T','NIL']);
});

test('Gray streams use the calling dynamic environment and distinguish waiting from EOF', t => {
  const { s, run } = gray();
  t.after(() => s.close());
  assert.deepEqual(run(`(require :ctk-gray)
    (defclass poller (ctk.gray:fundamental-character-input-stream) ())
    (defvar *next* :eof)
    (defmethod ctk.gray:stream-read-char ((s poller)) *next*)
    (let ((s (make-instance 'poller)))
      (values (streamp s)
              (let ((*next* nil)) (read-char-no-hang s nil :done))
              (let ((*next* #\\a)) (char-code (read-char s)))
              (read-char s nil :done)
              (handler-case (read-char s) (end-of-file (c) (eq (stream-error-stream c) s)))
              (close s)
              (handler-case (read-char s) (stream-error (c) (eq (stream-error-stream c) s)))))`),
  ['T','NIL','97',':DONE','T','T','T']);
});

const inputClass = `(require :ctk-gray)
  (defclass input (ctk.gray:fundamental-character-input-stream)
    ((remaining :initarg :remaining :accessor remaining)))
  (defmethod ctk.gray:stream-read-char ((s input))
    (or (pop (remaining s)) :eof))
  (defmethod ctk.gray:stream-unread-char ((s input) c)
    (push c (remaining s)) nil)
  (defun source (text) (make-instance 'input :remaining (coerce text 'list)))`;

test('reader, nested LOAD, echo and concatenation preserve an extensible input cursor', t => {
  const { s, run } = gray();
  t.after(() => s.close());
  run(inputClass);
  assert.deepEqual(run(`
    (let* ((s (source "λ 42")) (out (make-string-output-stream))
           (echo (make-echo-stream (make-concatenated-stream (make-string-input-stream "") s) out)))
      (values (listen echo) (peek-char nil echo) (read-char echo)
              (progn (unread-char #\\λ echo) (read-char echo)) (read echo)
              (get-output-stream-string out) (listen echo) (read s nil :done)))`),
    ['T','#\\λ','#\\λ','#\\λ','42','"λ 42"','NIL',':DONE']);
  assert.deepEqual(run(`
    (defvar *loaded*)
    (let ((s (source "(setq *loaded* (list *load-pathname* (+ 2 3)))")))
      (values (load s) (open-stream-p s) *loaded* (read-line s nil :done)))`),
    ['T','T','(NIL 5)',':DONE']);
  assert.deepEqual(run(`
    (let ((s (source (format nil "~%β~%c"))))
      (values (multiple-value-list (read-line s)) (multiple-value-list (read-line s))
              (multiple-value-list (read-line s)) (multiple-value-list (read-line s nil :end))))`),
    ['("" NIL)','("β" NIL)','("c" T)','(:END T)']);
});

test('ordinary Lisp slots preserve partial input and specializations across an image', t => {
  const { s, run } = gray();
  t.after(() => s.close());
  run(inputClass);
  assert.deepEqual(run(`(defparameter *s* (source "Aβ𝄞")) (read-char *s*)`), ['#\\A']);
  const fresh = restore(s.image().save());
  t.after(() => fresh.close());
  const p = printer(fresh.world);
  assert.deepEqual(fresh.evaluate(`(let ((v (make-string 4 :initial-element #\\-)))
    (values (streamp *s*) (read-sequence v *s* :start 1) v (read-char *s* nil :done) (close *s*)))`)
    .map(x => p.print(x)), ['T','3','"-β𝄞-"',':DONE','T']);
  assert.deepEqual(run('(read-char *s*)'), ['#\\β']);
});

test('binary LISTEN never reads an item and bulk transfers honor element boundaries', t => {
  const { s, run } = gray();
  t.after(() => s.close());
  assert.deepEqual(run(`
    (require :ctk-gray)
    (defclass bytes (ctk.gray:fundamental-binary-input-stream
                     ctk.gray:fundamental-binary-output-stream)
      ((items :initform nil :accessor items)))
    (defmethod ctk.gray:stream-listen ((s bytes)) (not (null (items s))))
    (defmethod ctk.gray:stream-write-byte ((s bytes) byte) (push byte (items s)))
    (defmethod ctk.gray:stream-read-byte ((s bytes)) (or (pop (items s)) :eof))
    (let* ((s (make-instance 'bytes)) (input (make-concatenated-stream s))
           (v (vector 0 0 0 0)) (src (vector 7 0 128 255 9)))
      (values (eq src (write-sequence src s :start 1 :end 4)) (listen s) (listen input)
              (read-byte input) (read-sequence v s :start 1) v
              (listen input) (read-byte s nil :end)))`),
    ['T','T','T','255','3','#(0 128 0 0)','NIL',':END']);
});

test('output composition keeps active Gray calls rooted through collection and restores captured output', t => {
  const { s, run } = gray();
  t.after(() => s.close());
  const w = s.world;
  let collections = 0;
  s.platform().install(w.intern('SWEEP'), 0, () => {
    w.heap.collect();
    collections++;
    return [];
  });
  assert.deepEqual(run(`
    (require :ctk-gray)
    (defclass sink (ctk.gray:fundamental-character-output-stream)
      ((text :initform (make-string-output-stream) :reader buffer)
       (col :initform 0 :accessor col)))
    (defmethod ctk.gray:stream-line-column ((s sink)) (col s))
    (defmethod ctk.gray:stream-write-char ((s sink) c)
      (sweep)
      (if (char= c #\\Newline) (setf (col s) 0) (incf (col s)))
      (write-char c (buffer s)))
    (let* ((s (make-instance 'sink)) (*standard-output* s)
           (other (make-string-output-stream))
           (all (make-broadcast-stream (make-synonym-stream '*standard-output*) other)))
      (write-string "λX" all :end 1)
      (fresh-line all)
      (format s "a~3T~A" 5)
      (pprint-logical-block (s nil :prefix "[" :suffix "]") (write-string "ok" s))
      (values (get-output-stream-string (buffer s))
              (get-output-stream-string other) (close all) (open-stream-p s)))`),
    ['"λ\na  5[ok]"','"λ\n"','T','T']);
  assert.equal(collections, Array.from('λ\na  5[ok]').length);
});

test('LISTEN follows EOF past empty constituents but preserves a would-block cursor', t => {
  const { s, run } = gray();
  t.after(() => s.close());
  let pending = true;
  s.input(wait => {
    if (!pending) return;
    if (!wait) return null;
    pending = false;
    return 'A';
  });
  run(inputClass);
  assert.deepEqual(run(`
    (let ((s (make-concatenated-stream (make-string-input-stream "") *standard-input* (source "B"))))
      (values (listen s) (length (concatenated-stream-streams s)) (read-char s)
              (listen s) (length (concatenated-stream-streams s)) (read-char s)))`),
    ['NIL','2','#\\A','T','1','#\\B']);
});
