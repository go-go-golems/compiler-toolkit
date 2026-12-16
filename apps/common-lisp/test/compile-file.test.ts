import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { Heap, memoryFiles, printer, Session, World } from '../src/index.ts';
import { headerLength } from '../src/world/artifact.ts';
import { fileFormat } from '../src/world/unit-wire.ts';

function fixture(stress = true) {
  const files = memoryFiles(memFS());
  const s = new Session(new World(new Heap({ stress, verify: true }))).files(files);
  const p = printer(s.world);
  function write(name: string, source: string | Uint8Array) {
    const f = files.open(name.split('/'), { input: false, output: true, exists: 'SUPERSEDE', missing: 'CREATE' })!;
    f.write(0, typeof source === 'string' ? new TextEncoder().encode(source) : source);
    f.close(false);
  }
  return { s, files, write, run: (source: string) => s.evaluate(source).map(x => p.print(x)), close() { s.close(); files.close(); } };
}

test('COMPILE-FILE-PATHNAME merges components, accepts compiler options and needs no filesystem', () => {
  const { s, run, close } = fixture();
  try {
    s.files();
    assert.deepEqual(run(`(let ((*default-pathname-defaults* #P"/src/current.lisp"))
      (values (namestring (compile-file-pathname "foo.lisp" :verbose nil :other t))
              (namestring (compile-file-pathname "lib/foo" :output-file "obj/"))
              (namestring (compile-file-pathname "bar" :output-file "/tmp/new.ext" :output-file "ignored"))
              (pathname-type (compile-file-pathname "LIB:TEST.LISP"))
              *compile-file-pathname* *compile-file-truename* *load-pathname* *load-truename*))`),
      ['"/src/foo.ctkfasl"', '"/src/lib/obj/foo.ctkfasl"', '"/tmp/new.ext"', '"CTKFASL"', 'NIL','NIL','NIL','NIL']);
  } finally { close(); }
});

test('COMPILE-FILE-PATHNAME accepts both open and closed file streams', () => {
  const { run, close } = fixture();
  try {
    assert.deepEqual(run(`(let* ((s (open "/foo.lisp" :direction :output))
                                 (before (compile-file-pathname s)))
      (close s)
      (values (namestring before) (equal before (compile-file-pathname s))))`),
      ['"/foo.ctkfasl"', 'T']);
  } finally { close(); }
});

test('compile-file publishes a reloadable unit with dynamic bindings and observer lifetime', () => {
  const { s, write, files, run, close } = fixture();
  try {
    files.mkdir(['src']);
    write('src/main.lisp', `
      (eval-when (:compile-toplevel)
        (defparameter *input* (list (namestring *compile-file-pathname*)
                                   (namestring *compile-file-truename*))))
      (defvar *count* 0)
      (defun result ()
        (load-time-value (list (incf *count*) (namestring *load-pathname*) (namestring *load-truename*))))`);
    const events: unknown[] = [];
    const stop = s.onCompile(e => events.push(e));
    assert.deepEqual(run(`(let ((*default-pathname-defaults* #P"/src/"))
      (multiple-value-bind (file warnings failure) (compile-file "main.lisp")
        (values (namestring file) warnings failure *input* (fboundp 'result))))`),
      ['"/src/main.ctkfasl"', 'NIL', 'NIL', '("/src/main.lisp" "/src/main.lisp")', 'NIL']);
    stop();
    assert.deepEqual(run(`(values (load "/src/main.ctkfasl") (result) (eq (result) (result))
      *load-pathname* *compile-file-truename*)`), ['T', '(1 "/src/main.ctkfasl" "/src/main.ctkfasl")', 'T', 'NIL', 'NIL']);
    run('(compile-file "/src/main.lisp" :output-file "temporary.bin")');
    run('(rename-file "/src/temporary.bin" "other.bin")');
    assert.deepEqual(run('(load "/src/other.bin" :external-format :ignored) (result)'),
      ['(2 "/src/other.bin" "/src/other.bin")']);
    assert.deepEqual(events, [{ input: '/src/main.lisp', output: '/src/main.ctkfasl', compileOnly: true }]);
  } finally { close(); }
});

test('nested source and compiled loads use one dynamic extent and preserve nonlocal control', () => {
  const { write, run, close } = fixture();
  try {
    write('outer.lisp', `(eval-when (:compile-toplevel) (load "/nested.lisp"))
      (load "/jump.lisp")`);
    write('nested.lisp', `(defparameter *paths* (list (namestring *load-truename*) (namestring *compile-file-truename*)))`);
    write('jump.lisp', `(throw 'done (list (namestring *load-pathname*) *compile-file-pathname*))`);
    assert.deepEqual(run(`(values (catch 'done (load (compile-file "/outer.lisp")))
      *paths* *load-truename* *compile-file-pathname* *load-pathname*)`),
      ['("/jump.lisp" NIL)', '("/nested.lisp" "/outer.lisp")', 'NIL', 'NIL', 'NIL']);
    assert.deepEqual(run('(load "/missing" :if-does-not-exist nil)'), ['NIL']);
    assert.deepEqual(run('(handler-case (load "/missing") (file-error () :missing))'), [':MISSING']);
  } finally { close(); }
});

test('caller-owned character and compiled octet streams remain open, positioned after input', () => {
  const { s, write, run, close } = fixture(false);
  try {
    assert.deepEqual(run(`(let ((in (make-string-input-stream "x(defparameter *from-string* (list *load-pathname* 31))")))
      (read-char in)
      (values (load in) *from-string* (open-stream-p in) (read-char in nil :eof)))`),
    ['T', '(NIL 31)', 'T', ':EOF']);
    const encoded = s.compile('(defparameter *binary* (list (namestring *load-truename*) 42))').encode();
    const bytes = new Uint8Array(1 + encoded.length);
    bytes.set(encoded, 1);
    write('binary.bin', bytes);
    assert.deepEqual(run(`(with-open-file (in "/binary.bin" :element-type '(unsigned-byte 8))
      (read-byte in)
      (values (load in) *binary* (open-stream-p in) (= (file-position in) (file-length in))))`),
    ['T', '("/binary.bin" 42)', 'T', 'T']);
  } finally { close(); }
});

test('warnings, print controls, nested diagnostics and subscriber disposal are scoped to the requested operation', () => {
  const { s, run, close, write } = fixture(false);
  try {
    let out = '';
    const published: string[] = [];
    s.output(text => { out += text; });
    const detach = s.onCompile(event => {
      assert(Object.isFrozen(event));
      published.push(event.input + (event.compileOnly ? '*' : ''));
    });
    const finish = s.onCompile(event => published.push(event.output));
    write('style.lisp', `(eval-when (:compile-toplevel) (signal (make-condition 'style-warning))) 42`);
    write('warn.lisp', `(eval-when (:compile-toplevel) (warn "warning"))`);
    write('nested.lisp', `(eval-when (:compile-toplevel :load-toplevel)
      (locally (eval-when (:execute) (compile-file "/style.lisp"))))`);
    assert.deepEqual(run('(multiple-value-list (compile-file "/style.lisp"))'),
      ['(#P"/style.ctkfasl" T NIL)']);
    assert.deepEqual(run(`(handler-bind ((warning #'muffle-warning))
      (multiple-value-list (compile-file "/warn.lisp")))`), ['(#P"/warn.ctkfasl" T T)']);
    assert.equal(out, '');
    finish();
    assert.deepEqual(run('(multiple-value-list (compile-file "/nested.lisp"))'),
      ['(#P"/nested.ctkfasl" NIL NIL)']);
    assert.deepEqual(published, ['/style.lisp*', '/style.ctkfasl', '/warn.lisp*', '/warn.ctkfasl',
      '/style.lisp*', '/nested.lisp*']);
    detach();
    run(`(let ((*compile-verbose* t) (*compile-print* t) (*load-verbose* t) (*load-print* t))
      (load (compile-file "/style.lisp")))`);
    assert.match(out, /Compiling \/style\.lisp.*Compiled \/style\.lisp.*Loading \/style\.ctkfasl.*42/s);
    out = '';
    run(`(let ((*compile-verbose* t) (*compile-print* t) (*load-verbose* t) (*load-print* t))
      (load (compile-file "/style.lisp" :verbose nil :print nil) :verbose nil :print nil))`);
    assert.equal(out, '');
  } finally { close(); }
});

test('COMPILE and COMPILE-FILE own separate diagnostics in either nesting order', () => {
  const { write, run, close } = fixture();
  try {
    write('inner.lisp', `(eval-when (:compile-toplevel) (warn "inner"))`);
    write('outer.lisp', `(eval-when (:compile-toplevel)
        (handler-bind ((warning #'muffle-warning)) (warn "local"))
        (handler-case (parse-integer "?") (parse-error () nil))
        (setf *inner* (cdr (multiple-value-list (compile nil '(lambda () (via-file)))))))
      (defun result () 46)`);
    run(`(defparameter *inner* nil)
         (defparameter *inner-file* nil)
         (defmacro via-file ()
           (setf *inner-file* (cdr (multiple-value-list (compile-file "/inner.lisp"))))
           (signal (make-condition 'style-warning))
           47)`);
    assert.deepEqual(run(`(handler-bind ((warning (lambda (c)
        (unless (typep c 'style-warning) (muffle-warning c)))))
      (multiple-value-bind (path w f) (compile-file "/outer.lisp")
        (load path)
        (values (result) w f *inner* *inner-file*)))`), ['46', 'NIL', 'NIL', '(T NIL)', '(T T)']);
  } finally { close(); }
});

test('COMPILE-FILE reports source errors to Lisp and leaves host exceptions with the host', () => {
  const { s, files, run, close, write } = fixture();
  try {
    const events: string[] = [];
    s.onCompile(event => events.push(event.input));
    run('(defparameter *cleanup* 0)');
    write('bad.lisp', `(defmacro expression () '(if t)) (defun result () (expression))`);
    assert.deepEqual(run(`(handler-case (unwind-protect (compile-file "/bad.lisp") (incf *cleanup*))
      (program-error () (values :caught *cleanup* *compile-file-pathname*)))`), [':CAUGHT', '1', 'NIL']);
    assert.throws(() => run('(compile-file "/bad.lisp")'), /bad\.lisp:\d+: wrong number of operands/);
    write('bad.lisp', `(defun result () (declare (special 10)) 50)`);
    assert.deepEqual(run(`(handler-case (compile-file "/bad.lisp") (program-error () :caught))`), [':CAUGHT']);
    assert.deepEqual(events, []);
    write('bad.lisp', `(defmacro expression () 50) (defun result () (expression))`);
    assert.deepEqual(run(`(multiple-value-bind (path w f) (compile-file "/bad.lisp")
      (values (namestring path) w f))`), ['"/bad.ctkfasl"', 'NIL', 'NIL']);
    assert.deepEqual(events, ['/bad.lisp']);
    const fresh = new Session().files(files);
    try {
      assert.deepEqual(fresh.evaluate('(load "/bad.ctkfasl") (result)').map(x => printer(fresh.world).print(x)), ['50']);
    } finally { fresh.close(); }
    const detach = s.onCompile(() => { throw Error('host observer failed'); });
    assert.throws(() => run(`(handler-case (compile-file "/bad.lisp") (error () :wrong))`), /host observer failed/);
    detach();
    assert.deepEqual(run('(load (compile-file "/bad.lisp")) (result)'), ['50']);
  } finally { close(); }
});

test('a borrowed stream reads one form at a time and remains positioned at the nonlocal exit', () => {
  const { write, run, close } = fixture();
  try {
    write('stop.lisp', `(defpackage #:other (:use #:cl))
      (in-package #:other)
      (setq *readtable* (copy-readtable))
      (set-macro-character #\\! (lambda (s c) (declare (ignore s c)) 31))
      (unwind-protect
        (throw :stop (list ! (package-name *package*) (namestring *load-pathname*)))
        (push :inner cl-user::*events*))
      173`);
    assert.deepEqual(run(`(defparameter *events* nil)
      (with-open-file (in "/stop.lisp")
        (let ((table *readtable*))
          (values (catch :stop (unwind-protect (load in) (push :outer *events*)))
                  *events* (read in) (eq table *readtable*) (package-name *package*) *load-pathname*)))`),
      ['(31 "OTHER" "/stop.lisp")', '(:OUTER :INNER)', '173', 'T', '"COMMON-LISP-USER"', 'NIL']);
  } finally { close(); }
});

test('bounded input handles fragmented reads and rejects invalid file bytes before user code', () => {
  const { s, write, run, files, close } = fixture(false);
  try {
    write('split.lisp', '(defparameter *name* "β🦉")');
    write('invalid.lisp', new Uint8Array([0xff]));
    write('partial.ctkfasl', s.compile('(defparameter *unexpected* t)').encode().subarray(0, -1));
    let mode = 'split', closed = 0;
    s.files({ ...files, open(path, request) {
      const input = files.open(path, request);
      if (!input || !request.input) return input;
      return {
        ...input, read(at, bytes) { return mode === 'stalled' ? 0 : input.read(at, bytes.subarray(0, 1)); },
        size() { return mode === 'large' ? Number.MAX_SAFE_INTEGER : input.size(); },
        close(abort) { closed++; input.close(abort); },
      };
    } });
    assert.deepEqual(run('(load (compile-file "/split.lisp")) *name*'), ['"β🦉"']);
    assert.equal(closed, 2);
    for (const file of ['invalid.lisp','partial.ctkfasl']) {
      assert.deepEqual(run('(handler-case (load "/'+file+'") (file-error (e) (namestring (file-error-pathname e))))'),
        ['"/'+file+'"']);
    }
    for (mode of ['large','stalled']) {
      assert.deepEqual(run('(handler-case (load "/split.lisp") (file-error () :caught))'), [':CAUGHT']);
    }
    assert.equal(closed, 6);
    assert.deepEqual(run("(boundp '*unexpected*)"), ['NIL']);
  } finally { close(); }
});

test('failed publication preserves the previous file and releases all temporary handles', () => {
  const { s, write, run, files, close } = fixture(false);
  try {
    write('change.lisp', '(defparameter *edit* :old)');
    run('(compile-file "/change.lisp")');
    write('change.lisp', '(defparameter *edit* :new)');
    for (const fail of ['write', 'short', 'finish', 'close', 'rename']) {
      let closed = false;
      s.files({ ...files,
        open(path, request) {
          const out = files.open(path, request);
          if (!out || !request.output) return out;
          assert.equal(request.exists, null);
          return { ...out,
            write(at, bytes) {
              out.write(at, fail === 'short' ? bytes.subarray(0, -1) : bytes);
              if (fail === 'write') throw Error('write failed');
            },
            finish() { if (fail === 'finish') throw Error('finish failed'); out.finish(); },
            close(abort) {
              assert.equal(closed, false);
              closed = true;
              out.close(abort);
              if (fail === 'close') throw Error('close failed');
            },
          };
        },
        rename() { assert.equal(closed, true); throw Error('rename failed'); },
      });
      assert.deepEqual(run('(handler-case (compile-file "/change.lisp") (file-error () :failed))'), [':FAILED']);
      assert.equal(closed, true);
      assert.deepEqual(files.entries([]), ['change.ctkfasl','change.lisp']);
      assert.deepEqual(run('(load "/change.ctkfasl") *edit*'), [':OLD']);
    }
  } finally { close(); }
});

function borrowed() {
  const { s, close, run } = fixture(false);
  s.files();
  const bytes = s.compile('(defparameter *borrowed* (list *load-pathname* *load-truename* 42))').encode();
  const w = s.world;
  let wire = bytes;
  s.platform().install(w.intern('PAYLOAD'), 0, () => [w.heap.fromOctets(Array.from(wire))]);
  s.platform().install(w.intern('SWEEP'), 0, () => { w.heap.collect(); return []; });
  s.evaluate(`(require :ctk-gray)
    (deftype my-octet () '(unsigned-byte 8))
    (defclass feed (ctk.gray:fundamental-binary-input-stream)
      ((data :initarg :data :reader contents)
       (cursor :initform 0 :accessor cursor)))
    (defmethod stream-element-type ((s feed)) 'my-octet)
    (defmethod ctk.gray:stream-read-byte ((s feed))
      (if (< (cursor s) (length (contents s)))
          (prog1 (aref (contents s) (cursor s)) (incf (cursor s)))
          :eof))
    (defclass bulk (feed) ())
    (defmethod ctk.gray:stream-read-sequence ((s bulk) buffer start end)
      (let* ((from (cursor s))
             (n (min (- (length (contents s)) from) (if (zerop from) 1 (- end start)))))
        (when (zerop from) (sweep))
        (replace buffer (contents s) :start1 start :end1 (+ start n) :start2 from)
        (incf (cursor s) n)
        (+ start n)))`);
  return { run, bytes, close, send: (payload: Uint8Array) => { wire = payload; } };
}

test('LOAD reads finite Gray and concatenated octet streams without a filesystem and keeps them open', t => {
  const { run, close } = borrowed();
  t.after(close);
  for (const name of ['feed', 'bulk']) {
    assert.deepEqual(run(`(let ((s (make-instance '${name} :data (payload))))
      (values (load s) *borrowed* (open-stream-p s) (read-byte s nil :done)))`),
    ['T', '(NIL NIL 42)', 'T', ':DONE']);
  }
  assert.deepEqual(run(`(let* ((data (payload))
        (a (make-instance 'feed :data (subseq data 0 1)))
        (b (make-instance 'feed :data (subseq data 1)))
        (s (make-concatenated-stream a b)))
      (values (load s) *borrowed* (open-stream-p a) (open-stream-p b)
              (open-stream-p s) (read-byte s nil :done)))`),
    ['T', '(NIL NIL 42)', 'T', 'T', 'T', ':DONE']);
});

test('borrowed compiled streams check framing before loading and preserve a Lisp transfer', t => {
  const { run, close, send, bytes } = borrowed();
  t.after(close);
  const checksum = bytes.slice(), huge = bytes.slice(), extra = new Uint8Array(bytes.length + 1);
  checksum[checksum.length - 1] ^= 1;
  extra.set(bytes);
  const prefix = fileFormat.length + 1;
  new DataView(huge.buffer).setUint32(prefix, 0xffffffff, true);
  for (const bad of [checksum, bytes.slice(0, -1), extra, huge]) {
    send(bad);
    const [caught, bound, consumed] = run(`(let ((s (make-instance 'bulk :data (payload))))
      (values (handler-case (load s) (stream-error (c) (eq (stream-error-stream c) s)))
              (boundp '*borrowed*) (cursor s)))`);
    assert.equal(caught, 'T');
    assert.equal(bound, 'NIL');
    if (bad === huge) assert.equal(consumed, String(headerLength(fileFormat)));
  }
  assert.deepEqual(run(`(defclass bad-count (feed) ())
    (defmethod ctk.gray:stream-read-sequence ((s bad-count) x start end) (1+ end))
    (defclass signed (feed) ())
    (defmethod stream-element-type ((s signed)) '(signed-byte 8))
    (flet ((rejected (kind)
             (handler-case (load (make-instance kind))
               (stream-error () :rejected))))
      (values (rejected 'bad-count) (rejected 'signed)))`), [':REJECTED', ':REJECTED']);
  assert.deepEqual(run(`(defclass escape (feed) ())
    (defmethod ctk.gray:stream-read-sequence ((s escape) x start end)
      (throw 'outside :crossed))
    (let ((s (make-instance 'escape)))
      (values (catch 'outside (load s)) (open-stream-p s) (boundp '*borrowed*)))`),
    [':CROSSED', 'T', 'NIL']);
});
