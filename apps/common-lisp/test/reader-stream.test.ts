import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(t: test.TestContext, stress = false) {
  const world = new World(new Heap({ stress, verify: stress }));
  const session = new Session(world), show = printer(world);
  t.after(() => session.close());
  const run = (source: string) => session.evaluate(source, 'reader-call.lisp');
  const check = (source: string, ...expected: string[]) => {
    assert.deepEqual(run(source).map(value => show.print(value)), expected, source);
  };
  return { world, session, run, check };
}

test('the host and Lisp must both permit read-time evaluation, even during recursive reads', t => {
  const { session, check, run } = fixture(t);
  const denied = '(handler-case (read-from-string "#.(incf *seen*)") (reader-error () :denied))';
  run('(defparameter *seen* 0)');
  check('(let ((*read-eval* t)) ' + denied + ')', ':DENIED');
  assert.throws(() => run('#.(incf *seen*)'), /read-time evaluation is disabled/);
  session.readEval(true);
  check('(let ((*read-eval* nil)) ' + denied + ')', ':DENIED');
  check('(let ((*read-suppress* t)) (read-from-string "#.(incf *seen*)"))', 'NIL', '15');
  check('(let ((*features* nil)) (read-from-string "#+off #.(incf *seen*) 7"))', '7', '23');
  check('*seen*', '0');
  check('(read-from-string "#.(values 3 4)")', '3', '14');
  check("#.'(+ 4 5)", '9');
  check("(let ((*seen* 40)) (read-from-string \"#.(incf *seen*)\"))", '41', '15');
  check('*seen*', '0');
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore c)) (let ((*read-suppress* t)) (read s t nil t))))");
  check('(read-from-string "!#.(incf *seen*)")', 'NIL', '16');
  check('*seen*', '0');
  session.readEval(false);
  check(denied, ':DENIED');
});

test('a recursive reader shares pending labels while a different stream gets its own definitions', t => {
  const { run, check } = fixture(t, true);
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore c))" +
    " (let ((v (read-from-string \"#1=(20)\"))) (cons (car v) (read s t nil t)))))");
  check('(let ((x (read-from-string "#1=(10 . !#1#)"))) (values (car x) (cadr x) (eq (cddr x) x)))',
    '10', '20', 'T');
  check('(handler-case (read-from-string "#1#") (reader-error () :unbound))', ':UNBOUND');
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore c)) (read s t nil t)))");
  check('!(+ 8 3)', '11');
  check("'#1=!(a . #1#)", '#1=(A . #1#)');
  check('(read-from-string "!nil")', 'NIL', '4');
});

test('both direct and dispatch closures survive a copied readtable and are reclaimed on replacement', t => {
  const { world: w, run, check } = fixture(t, true);
  const [source, direct, dispatch] = run(
    '(let ((rt (copy-readtable nil)) (value (list 39)))' +
    ' (set-macro-character #\\! (lambda (s c) (declare (ignore s c)) (car value)) nil rt)' +
    ' (make-dispatch-macro-character #\\@ nil rt)' +
    ' (set-dispatch-macro-character #\\@ #\\x (lambda (s c n) (declare (ignore s c)) (+ n (car value))) rt)' +
    ' (setq *readtable* (copy-readtable rt))' +
    ' (values rt (get-macro-character #\\! rt) (get-dispatch-macro-character #\\@ #\\X rt)))');
  run('nil');
  w.heap.collect();
  assert.equal(w.heap.alive(source), false);
  assert.equal(w.heap.alive(direct), true);
  assert.equal(w.heap.alive(dispatch), true);
  check('(values ! @3x @9007199254740993X)', '39', '42', '9007199254741032');
  check('(let ((*readtable* (copy-readtable)))' +
    ' (set-dispatch-macro-character #\\@ #\\x (lambda (s c n) (declare (ignore s c n)) 0))' +
    ' (read-from-string "@3x"))', '0', '3');
  check('@3x', '42');
  run('(copy-readtable nil *readtable*) nil');
  w.heap.collect();
  assert.equal(w.heap.alive(direct), false);
  assert.equal(w.heap.alive(dispatch), false);
});

test('a macro returning no values skips a token, a nonlocal exit leaves the stream usable', t => {
  const { run, check } = fixture(t);
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore s c)) (values)))");
  check('(read-from-string "(a !)")', '(A)', '5');
  check('(read-from-string "!" nil :end)', ':END', '1');
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore c)) (throw 'exit (read s t nil t))))");
  check("(with-input-from-string (s \"!42 7\") (values (catch 'exit (read s)) (read s)))", '42', '7');
  check("(handler-case (read-from-string \"#1#\") (reader-error (c) (streamp (stream-error-stream c))))", 'T');
});

test('character and token boundaries agree with readtable macros, bounded Unicode strings and EOF', t => {
  const { check, run } = fixture(t);
  check('(read-from-string "😀  🍊  rest" t nil :start 2 :end 6)', '|🍊|', '5');
  check('(read-from-string "😀 x" nil nil :start 1 :end 2 :preserve-whitespace t)', 'NIL', '2');
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore s c)) :bang) t)");
  check('(read-from-string "a!b")', 'A!B', '3');
  check('(read-from-string "!a")', ':BANG', '1');
  check("(multiple-value-bind (f flag) (get-macro-character #\\!) (values (functionp f) flag))", 'T', 'T');
  check('(read-from-string "one two" t nil :preserve-whitespace t)', 'ONE', '3');
  check('(read-from-string "   " nil :eof)', ':EOF', '3');
  for (const source of ['(', '#S(', '#(', '"x', '#| incomplete', '#1=', '#\\', "'"]) {
    check('(handler-case (read-from-string ' + JSON.stringify(source) +
      ' nil :eof) (end-of-file (e) (streamp (stream-error-stream e))))', 'T');
  }
});

test('readers preserve signed zero, radix, logical strings and the caller’s feature and float bindings', t => {
  const { world: w, check, run } = fixture(t);
  const [x, y, z] = run("(let ((*read-default-float-format* 'double-float))" +
    ' (values (read-from-string "-0.0") (read-from-string "-0.0f0") (read-from-string "-0e9")))');
  assert.deepEqual([x, y, z].map(value => w.heap.floatFormat(value)), ['double', 'single', 'double']);
  for (const value of [x, y, z]) assert.equal(Object.is(w.heap.floatValue(value), -0), true);
  check('(let ((*read-base* 16)) (read-from-string "(1E2 10. #o10 3/a)"))', '(482 10 8 3/10)', '18');
  check('(let ((*features* (list :x))) (read-from-string "#+(not x) 8 #+x 9"))', '9', '17');
  check('(read-from-string (make-array 4 :element-type \'character :displaced-to "x 12!"' +
    ' :displaced-index-offset 1 :fill-pointer 3))', '12', '3');
  check('(read-from-string "#P\\"a/b.lisp\\"")', '#P"a/b.lisp"', '12');
});

test('source spans include characters consumed directly by the Lisp callback', t => {
  const { session, run, world: w } = fixture(t, true);
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore c)) (read-char s)))");
  const frame = session.source('!😀 next', 'unicode.lisp');
  try {
    const a = frame.read()!, b = frame.read()!;
    assert.deepEqual([a.file, a.start, a.end, a.value], ['unicode.lisp', 0, 3, w.heap.character('😀')]);
    assert.deepEqual([b.start, b.end, b.value], [4, 8, w.intern('NEXT')]);
    assert.equal(frame.read(), undefined);
  } finally { frame.close(); }
});

test('saved ordinary and dispatch readers are independently callable, including after replacement', t => {
  const { world: w, run, check } = fixture(t, true);
  run("(defparameter *quote-reader* (get-macro-character #\\'))" +
    " (defparameter *base16* (get-dispatch-macro-character #\\# #\\x))" +
    " (set-macro-character #\\' (lambda (s c) (declare (ignore s c)) 7))" +
    " (set-dispatch-macro-character #\\# #\\x (lambda (s c n) (declare (ignore s c n)) 8))");
  w.heap.collect();
  check("(with-input-from-string (s \"word\") (funcall *quote-reader* s #\\'))", '(QUOTE WORD)');
  check("(with-input-from-string (s \"ff\") (funcall *base16* s #\\X nil))", '255');
  check("(values (read-from-string \"'\") (read-from-string \"#x\"))", '7', '8');
  check("(get-macro-character #\\a)", 'NIL', 'NIL');
  check("(get-dispatch-macro-character #\\# #\\0)", 'NIL');
});

test('suppression invokes custom functions in the suppressed context without interning skipped data', t => {
  const { run, check, world: w } = fixture(t);
  run("(defparameter *skips* 0)" +
    " (set-macro-character #\\! (lambda (s c) (declare (ignore c))" +
    " (when *read-suppress* (incf *skips*)) (read s t nil t)))");
  check('(read-from-string "#+missing !unknown:zz #+missing !forbidden 10")', '10', '45');
  check('*skips*', '2');
  assert.equal(w.current.find('FORBIDDEN'), undefined);
});

test('suppression consumes undefined dispatch tokens and preserves structural reader errors', t => {
  const { world, check } = fixture(t);
  check('(let ((*read-suppress* t)) (read-from-string "#garbage"))', 'NIL', '8');
  check('(let ((*read-suppress* t)) (read-from-string "#g" nil :eof))', ':EOF', '2');
  check('(values (read-from-string "(#+absent #9gmissing:word #+absent #wfoo| with space| 17)"))', '(17)');
  assert.equal(world.current.find('GARBAGE'), undefined);
  for (const token of ['#<', '#)', '# '])
    check(`(handler-case (let ((*read-suppress* t)) (read-from-string "${token}"))
              (reader-error () :invalid))`, ':INVALID');
  check('(handler-case (read-from-string "#garbage") (reader-error () :invalid))', ':INVALID');
});

test('READ on a terminal waits for required characters only and preserves a subsequent form', t => {
  const { session, check } = fixture(t);
  const chunks = ['(', 'α', ' 2', ')'];
  const requests: boolean[] = [];
  session.input(wait => {
    requests.push(wait);
    if (chunks.length) return chunks.shift();
    if (wait) throw Error('requested another terminal chunk after a complete object');
    return null;
  });
  // Reading applies CTK's one-character case rule. Greek alpha is uncased.
  check('(let ((x (read))) (values (symbol-name (first x)) (second x)))', '"α"', '2');
  assert.deepEqual(requests, [true, true, true, true, false]);
  chunks.push('hello ', 'world ');
  check('(values (read) (read))', 'HELLO', 'WORLD');
});

test('nested independent READ shadows labels, recursive READ-DELIMITED-LIST shares them', t => {
  const { check, run } = fixture(t);
  run("(set-syntax-from-char #\\] #\\))" +
    " (set-macro-character #\\[ (lambda (s c) (declare (ignore c)) (read-delimited-list #\\] s t)))" +
    " (set-macro-character #\\! (lambda (s c) (declare (ignore c)) (read s)))");
  check('(let ((x (read-from-string "#1=[a #1#]"))) (eq x (second x)))', 'T');
  check('(read-from-string "(#1=1 !#1=2 #1#)")', '(1 2 1)', '16');
});

test('changing the syntax table during a read changes the next token without altering existing graph labels', t => {
  const { run, check } = fixture(t);
  run("(set-macro-character #\\! (lambda (s c) (declare (ignore s c))" +
    " (setf (readtable-case *readtable*) :preserve) (values)))");
  check('(let ((*readtable* (copy-readtable))) (read-from-string "(#1=first ! second #1#)"))',
    '(FIRST |second| FIRST)', '23');
});

test('READ-FROM-STRING respects leftmost keyword values and strict malformed input checks', t => {
  const { check } = fixture(t);
  check('(read-from-string "7123  " t nil :start 1 :start 2)', '123', '5');
  check('(read-from-string "7123  " t nil :end 4 :end 2)', '7123', '4');
  check('(read-from-string "( ) " t nil :preserve-whitespace t :preserve-whitespace nil)', 'NIL', '3');
  check('(read-from-string "foo " t nil :other 1 :allow-other-keys t :allow-other-keys nil)', 'FOO', '4');
  check('(handler-case (read-from-string "foo " t nil :other 1 :allow-other-keys nil :allow-other-keys t)' +
    ' (program-error () :rejected))', ':REJECTED');
  for (const malformed of ['#S(unknown)', 'missing:foo', '1/0', '#xZZ', '#2r5', '#C(1)', '#2A(1 2)', '#2A((1) (2 3))', '#1=#1#', '#99999999(2)']) {
    check('(handler-case (read-from-string ' + JSON.stringify(malformed) +
      ') (reader-error (e) (streamp (stream-error-stream e))))', 'T');
  }
});

test('explicit host readtable selection roots copied Lisp entries until the reader is closed', t => {
  const { session, run, world: w } = fixture(t, true);
  const [fn] = run("(let ((x (list 81))) (set-macro-character #\\! (lambda (s c) (declare (ignore s c)) (car x))))" +
    " (get-macro-character #\\!)");
  const input = session.source('! !').using(w.readtable.copy());
  try {
    run('(copy-readtable nil *readtable*) nil');
    w.heap.collect();
    assert.equal(w.heap.alive(fn), true);
    assert.equal(input.read()?.value, w.heap.integer(81n));
    w.heap.collect();
    assert.equal(input.read()?.value, w.heap.integer(81n));
  } finally { input.close(); }
  w.heap.collect();
  assert.equal(w.heap.alive(fn), false);
  assert.equal(input.offset, 3);
});
