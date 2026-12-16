import assert from 'node:assert/strict';
import test from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { Heap, Session, World, memoryFiles, printer } from '../src/index.ts';
import { Machine } from '../src/world/machine.ts';
import { Streams } from '../src/world/streams.ts';

function fixture(stress = false) {
  const heap = new Heap({ stress, verify: stress });
  const s = new Session(new World(heap));
  const p = printer(s.world);
  const run = (src: string) => s.evaluate(src, 'streams.lisp').map(word => p.print(word));
  return { s, heap, run };
}

test('each specialized stream has a nominal class and the correct direction', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (let* ((i (make-string-input-stream "A")) (o (make-string-output-stream))
           (items (list i o (make-synonym-stream '*standard-input*)
                       (make-two-way-stream i o) (make-echo-stream i o)
                       (make-broadcast-stream o o) (make-concatenated-stream i))))
      (mapcar (lambda (x)
                (list (type-of x) (typep x 'stream) (streamp x)
                      (input-stream-p x) (output-stream-p x) (open-stream-p x)))
              items))`), [
    '((STRING-STREAM T T T NIL T) (STRING-STREAM T T NIL T T) (SYNONYM-STREAM T T T NIL T) ' +
    '(TWO-WAY-STREAM T T T T T) (ECHO-STREAM T T T T T) (BROADCAST-STREAM T T NIL T T) ' +
    '(CONCATENATED-STREAM T T T NIL T))']);
  assert.deepEqual(run('(values (streamp 42) (streamp #()) (streamp *terminal-io*))'), ['NIL', 'NIL', 'T']);
});

test('nested broadcast independently freshens each destination and visits a shared child twice', () => {
  const { run } = fixture(true);
  assert.deepEqual(run(`
    (let* ((x (make-string-output-stream)) (y (make-string-output-stream))
           (inner (make-broadcast-stream x y)) (both (make-broadcast-stream inner x)))
      (write-string "head" x)
      (values (fresh-line inner) (fresh-line inner)
              (progn (write-line "ok" both) (close both) (open-stream-p inner))
              (eq (car (broadcast-stream-streams inner)) x)
              (get-output-stream-string x) (get-output-stream-string y)))`),
    ['NIL', 'NIL', 'T', 'T', '"head\nok\nok\n"', '"ok\n"']);
});

test('synonyms resolve lexically nested special bindings and diagnose dynamic cycles', () => {
  const { run } = fixture(true);
  assert.deepEqual(run(`
    (let ((s (make-synonym-stream '*standard-output*)))
      (values (eq (synonym-stream-symbol s) '*standard-output*)
              (with-output-to-string (*standard-output*)
                (write-string "out" s)
                (write-string (with-output-to-string (*standard-output*) (write-string "inner" s)) s))
              (let ((*standard-output* s))
                (handler-case (terpri s) (stream-error (c) (eq (stream-error-stream c) s))))))`),
    ['T', '"outinner"', 'T']);
  assert.deepEqual(run(`
    (let* ((s (make-synonym-stream '*standard-output*))
           (*standard-output* (make-broadcast-stream s)))
      (handler-case (write-char #\\a) (stream-error () :cycle)))`), [':CYCLE']);
});

test('concatenation advances at EOF, echo covers skipped characters once and permits one unread', () => {
  const { run } = fixture(true);
  assert.deepEqual(run(String.raw`
    (let* ((head (make-string-input-stream "  ")) (tail (make-string-input-stream "α😀!"))
           (all (make-concatenated-stream head (make-string-input-stream "") tail))
           (out (make-string-output-stream)) (echo (make-echo-stream all out)))
      (values (length (concatenated-stream-streams all)) (char-code (peek-char #\😀 echo))
              (length (concatenated-stream-streams all)) (get-output-stream-string out)
              (unread-char (read-char echo) echo)
              (handler-case (unread-char #\😀 echo) (stream-error () :rejected))
              (char-code (read-char echo)) (char-code (read-char echo))
              (read-char echo nil :done) (get-output-stream-string out)
              (eq (echo-stream-input-stream echo) all)
              (eq (echo-stream-output-stream echo) out)
              (close echo) (open-stream-p all) (open-stream-p out)))`), [
    '3', '128512', '1', '"  α"', 'NIL', ':REJECTED', '128512', '33', ':DONE', '"😀!"', 'T', 'T', 'T', 'T', 'T']);
});

test('read-line distinguishes an empty line, an unterminated line, EOF and no available character', () => {
  const { s, run } = fixture();
  const chunks = [null, '\nαβ', 'γ'];
  const waits: boolean[] = [];
  s.input(wait => { waits.push(wait); return chunks.shift(); });
  assert.deepEqual(run(`
    (list (read-char-no-hang nil nil :eof) (listen) (listen)
          (multiple-value-list (read-line)) (multiple-value-list (read-line))
          (multiple-value-list (read-line nil nil :eof))
          (handler-case (read-char)
            (end-of-file (e) (eq (stream-error-stream e) *standard-input*))))`),
    ['(NIL T T ("" NIL) ("αβγ" T) (:EOF T) T)']);
  assert.deepEqual(waits, [false, false, true, true, true, true]);
});

test('terminal designators, channels and dynamic query streams share the same protocol', () => {
  const { s, run } = fixture();
  const sink: string[] = [];
  s.output((text, stream) => sink.push(stream + '=' + text));
  assert.deepEqual(run(`
    (with-output-to-string (*standard-output*)
      (write-string "terminal" t) (write-string "standard" nil)
      (write-string "error" *error-output*))`), ['"standard"']);
  assert.deepEqual(sink, ['output=terminal', 'error=error']);
  assert.deepEqual(run(`
    (let* ((i (make-string-input-stream "maybe
 yes
n
")) (o (make-string-output-stream))
           (*query-io* (make-two-way-stream i o)))
      (values (yes-or-no-p "Choose ~D" 3) (y-or-n-p)
              (eq i (two-way-stream-input-stream *query-io*))
              (eq o (two-way-stream-output-stream *query-io*))
              (get-output-stream-string o)))`),
    ['T', 'NIL', 'T', 'T', '"Choose 3Please answer yes or no. "']);
});

test('string positions count scalars, SETF :index addresses the original string on normal exit', () => {
  const { run } = fixture(true);
  assert.deepEqual(run(`
    (let ((mark (list -1)) (n 0) (seen nil))
      (values (multiple-value-list
                (with-input-from-string (s "💻xyz" :end 3 :index (car mark) :start (incf n))
                  (setq seen s)
                  (values (file-position s) (char-code (read-char s)) (file-position s)
                          (read-line s))))
              mark n (streamp seen) (open-stream-p seen)
              (handler-case (listen seen) (stream-error (c) (eq seen (stream-error-stream c))))))`),
    ['(0 120 1 "y")', '(3)', '1', 'T', 'NIL', 'T']);
  assert.deepEqual(run(`
    (let ((idx 13) (seen nil))
      (values (catch 'stop
        (with-input-from-string (s "abc" :index idx)
          (setq seen s) (read-char s) (throw 'stop 45))) idx (open-stream-p seen)))`),
    ['45', '13', 'NIL']);
});

test('fill-pointer output grows the actual array and preserves body values and declarations', () => {
  const { run } = fixture(true);
  assert.deepEqual(run(`
    (let ((v (make-array 1 :element-type 'character :fill-pointer 1 :adjustable t :initial-element #\\a))
          (seen nil) (n 0))
      (values (multiple-value-list (with-output-to-string (s v :element-type (incf n))
                (declare (special s))
                (setq seen s) (write-string "😀b" s)
                (values (length v) (char-code (char v 1)))))
              v n (fill-pointer v) (open-stream-p seen)))`), ['(3 128512)', '"a😀b"', '1', '3', 'NIL']);
  assert.deepEqual(run(`
    (let ((s (make-string-output-stream)))
      (write-string "A😀XY" s)
      (file-position s 1) (write-string "水" s)
      (values (file-position s) (get-output-stream-string s) (file-position s)
              (fresh-line s) (get-output-stream-string s)))`), ['2', '"A水XY"', '0', 'NIL', '""']);
});

test('read-sequence and write-sequence respect bounds and displaced storage on both stream kinds', () => {
  const { s, run } = fixture(true);
  const mem = memFS();
  s.files(memoryFiles(mem));
  assert.deepEqual(run(`
    (let* ((v (make-array 5 :initial-element 7))
           (view (make-array 3 :displaced-to v :displaced-index-offset 1 :fill-pointer 2)))
      (values (with-input-from-string (i "abc") (read-sequence view i :start 1))
              (char-code (aref v 2)) (aref v 3)
              (with-output-to-string (o) (write-sequence view o :start 1))))`), ['2', '97', '7', '"a"']);
  assert.deepEqual(run(`
    (let ((data (list 8 -32768 32767 7)) (out (list nil nil nil nil)))
      (with-open-file (s "data" :direction :output :element-type '(signed-byte 16))
        (write-sequence data s :start 1 :end 3)
        (write-byte -1 s) (finish-output s))
      (with-open-file (s "data" :element-type '(signed-byte 16))
        (values (stream-element-type s) (file-length s)
                (read-sequence out s) out (read-byte s nil :eof)
                (file-position s 1) (read-byte s) (file-position s))))`),
    ['(SIGNED-BYTE 16)', '3', '3', '(-32768 32767 -1 NIL)', ':EOF', 'T', '32767', '2']);
  assert.deepEqual(Array.from(mem.read('data')!), [128, 0, 127, 255, 255, 255]);
});

test('file-position reports octets and never consumes peeked data, even across collection and aliases', () => {
  const { s, run } = fixture(true);
  const mem = memFS();
  mem.write('words', new TextEncoder().encode('😀αZ'));
  s.files(memoryFiles(mem));
  assert.deepEqual(run(`
    (with-open-file (*standard-input* "words" :direction :io :if-exists :overwrite)
      (let ((f (make-synonym-stream '*standard-input*)))
        (values (file-length f) (file-string-length f "😀α") (file-position f)
                (char-code (peek-char nil f)) (file-position f)
                (char-code (read-char f)) (file-position f)
                (unread-char (read-char f) f) (file-position f)
                (char-code (read-char f)) (file-position f)
                (file-namestring f)
                (progn (write-string "!" f) (file-position f))
                (file-position f :start) (read-line f))))`),
    ['7', '6', '0', '128512', '0', '128512', '4', 'NIL', '4', '945', '6', '"words"', '7', 'T', '"😀α!"']);
  assert.deepEqual(s.describe().streams, { openFiles: 0, pending: 0 });
});

test('close policy follows normal completion even for nil results, zero values and nonlocal exits', () => {
  const { s, run } = fixture(true);
  const mem = memFS();
  s.files(memoryFiles(mem));
  assert.deepEqual(run(`
    (with-open-file (s "new" :direction :output)
      (write-string "initial" s) (values))`), []);
  assert.deepEqual(run(`
    (defparameter *retained* nil)
    (catch 'cancel
      (with-open-file (s "new" :direction :output :if-exists :supersede)
        (setq *retained* s)
        (write-string "replacement" s)
        (throw 'cancel (values 1 2))))`), ['1', '2']);
  assert.deepEqual(run(`
    (values (open-stream-p *retained*) (streamp *retained*)
            (file-namestring *retained*) (file-namestring (truename *retained*))
            (with-open-file (s "new") (read-line s))
            (with-open-file (s "missing" :if-does-not-exist nil) (null s)))`),
    ['NIL', 'T', '"new"', '"new"', '"initial"', 'T']);
  assert.deepEqual(run(`
    (handler-case
        (with-open-file (s "new" :direction :output :if-exists :supersede)
          (write-string "unpublished" s) (error "stop"))
      (error () :caught))`), [':CAUGHT']);
  assert.equal(new TextDecoder().decode(mem.read('new')), 'initial');
  assert.deepEqual(s.describe().streams, { openFiles: 0, pending: 0 });
});

test('metadata holds a file open through a composite, collection only queues abort, host boundary drains it', () => {
  const { s, heap, run } = fixture();
  const files = memoryFiles(memFS());
  const closed: boolean[] = [];
  const open = files.open.bind(files);
  files.open = (path, request) => {
    const file = open(path, request)!;
    const close = file.close.bind(file);
    file.close = abort => { closed.push(abort); close(abort); };
    return file;
  };
  s.files(files);
  run(`(defparameter *out* (make-broadcast-stream (open "hold" :direction :output)))`);
  heap.collect();
  assert.equal(s.describe().streams.openFiles, 1);
  assert.deepEqual(run('(progn (write-string "safe" *out*) (setq *out* nil))'), ['NIL']);
  heap.collect();
  assert.equal(s.describe().streams.pending, 1);
  assert.deepEqual(closed, []);
  run('42');
  assert.deepEqual(closed, [true]);
  run('(defparameter *end* (open "end" :direction :output))');
  s.close();
  s.close();
  assert.deepEqual(closed, [true, true]);
  assert.equal(files.stat(['end']), undefined);
  assert.equal(files.stat(['hold']), undefined);
  files.close();
});

test('intercepted output restores the original column and callback after nested transfers', () => {
  const w = new World(new Heap({ stress: true, verify: true })), m = new Machine(w);
  const io = new Streams(w, m);
  const seen: string[] = [];
  const result = io.capture(s => {
    io.write(s, 'π');
    io.withOutput(s, x => seen.push('outer=' + x), () => {
      assert.equal(io.column(s), 1);
      io.write(s, '😀');
      assert.throws(() => io.withOutput(s, x => seen.push('inner=' + x), () => {
        io.write(s, '\n');
        assert.equal(io.column(s), 0);
        w.heap.collect();
        throw Error('transfer');
      }), /transfer/);
      assert.equal(io.column(s), 2);
      io.write(s, 'Z');
    });
    assert.equal(io.column(s), 1);
    io.write(s, 'X');
  });
  assert.equal(result, 'πX');
  assert.deepEqual(seen, ['outer=😀', 'inner=\n', 'outer=Z']);
});

test('file length checks the endpoint and NIL character storage preserves the empty element type', () => {
  const { run } = fixture();
  assert.deepEqual(run(`
    (let* ((x (make-string-input-stream "abc")) (y (make-string-output-stream :element-type nil))
           (z (make-echo-stream x y)))
      (values (stream-element-type y) (array-element-type (get-output-stream-string y))
              (handler-case (file-length x) (type-error (c) (eq x (type-error-datum c))))
              (handler-case (file-length z) (type-error (c) (eq z (type-error-datum c))))
              (handler-case (write-string "x" y) (stream-error (c) (eq y (stream-error-stream c))))
              (file-length (make-broadcast-stream))))`),
    ['NIL', 'NIL', 'T', 'T', 'T', '0']);
  assert.deepEqual(run(`
    (let ((empty (make-array 0 :element-type nil)))
      (values (eq empty (write-string empty)) (eq empty (write-line empty))))`), ['T', 'T']);
});

test('a source reader keeps its UTF-16 end offset after the stream has been reclaimed', () => {
  const { s, heap } = fixture(true);
  const text = '(list "😀")\n';
  const input = s.source(text);
  assert.equal(input.read()!.end, text.length - 1);
  assert.equal(input.read(), undefined);
  heap.collect();
  assert.equal(input.offset, text.length);
  input.close();
});

test('a macro sees one shared cursor for unread and seek while outer spans stay in UTF-16', () => {
  const { s, run, heap } = fixture(true);
  run(String.raw`
    (set-macro-character #\!
      (lambda (s c)
        (declare (ignore c))
        (let ((before (file-position s)))
          (unread-char (read-char s) s)
          (let ((next (char-code (peek-char nil s))))
            (file-position s (+ before 2))
            (list before next (read s t nil t))))))`);
  const src = '!😀X12 43';
  const input = s.source(src);
  try {
    const first = input.read()!;
    assert.equal(printer(s.world).print(first.value), '(1 128512 12)');
    assert.equal(first.end, src.indexOf(' '));
    heap.collect();
    const second = input.read()!;
    assert.equal(second.start, src.indexOf('43'));
    assert.equal(second.end, src.length);
    assert.equal(heap.integerValue(second.value), 43n);
  } finally { input.close(); }
});

test('component direction is an inspectable type requirement for the offending stream', t => {
  const { s, run } = fixture(true);
  t.after(() => s.close());
  assert.deepEqual(run(`
    (let* ((in (make-string-input-stream "x")) (out (make-string-output-stream))
           (*standard-input* in) (alias (make-synonym-stream '*standard-input*)))
      (flet ((check (thunk bad good)
               (handler-case (funcall thunk)
                 (type-error (c)
                   (let ((expected (type-error-expected-type c)))
                     (and (eq bad (type-error-datum c))
                          (not (typep bad expected)) (typep good expected)
                          (not (typep 1 expected))))))))
        (values
          (check (lambda () (make-broadcast-stream out alias)) alias out)
          (check (lambda () (make-concatenated-stream in out)) out alias)
          (check (lambda () (make-two-way-stream out out)) out in)
          (check (lambda () (make-two-way-stream in in)) in out)
          (check (lambda () (make-echo-stream out out)) out in)
          (check (lambda () (make-broadcast-stream 1)) 1 out)
          (read-char alias))))`), ['T', 'T', 'T', 'T', 'T', 'T', '#\\x']);
});
