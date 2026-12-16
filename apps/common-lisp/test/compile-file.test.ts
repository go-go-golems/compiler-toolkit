import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { Heap, memoryFiles, printer, Session, World } from '../src/index.ts';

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
