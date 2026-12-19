import assert from 'node:assert/strict';
import test from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { Heap, memoryFiles, printer, Repl, restore, Session, World } from '../src/index.ts';
import { Machine } from '../src/world/machine.ts';
import { Streams } from '../src/world/streams.ts';
import { Platform } from '../src/world/platform.ts';

const stress = () => new World(new Heap({ verify: true, stress: true }));

test('host facts are explicit per session and passive inspection cannot resolve a module', () => {
  const s = new Session(stress());
  try {
    const show = printer(s.world);
    const run = (text: string) => s.evaluate(text).map(x => show.print(x));
    const visits: string[] = [];
    const platform = s.platform().identify('MACHINE-INSTANCE', 'unit')
      .identify('SOFTWARE-VERSION', '6').identify('LONG-SITE-NAME', 'Example')
      .modules(name => { visits.push(name); return undefined; })
      .doc(({ params }) => ({ summary: params.identity['MACHINE-INSTANCE'] + ' test environment' }));
    assert.equal(platform.help().summary, 'unit test environment');
    const description = platform.describe();
    description.identity['MACHINE-INSTANCE'] = 'changed';
    assert.equal(description.moduleLookup, true);
    assert.deepEqual(run('(values (lisp-implementation-type) (lisp-implementation-version) (machine-instance) ' +
      '(software-version) (machine-version) (short-site-name) (long-site-name))'),
      ['"CTK"', '"0.1.0"', '"unit"', '"6"', 'NIL', 'NIL', '"Example"']);
    if (process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch))
      assert.deepEqual(run('(values (machine-type) (software-type))'), [process.arch === 'x64' ? '"X86-64"' : '"ARM64"', '"Linux"']);
    const { world: w } = s;
    assert.throws(() => platform.install(w.uninterned('TEMP'), 0, () => []), /interned name/);
    platform.install(w.intern('ECHO-HOST'), [1, 2], args => {
      w.heap.collect();
      return args;
    });
    assert.deepEqual(run('(echo-host (list 4) 7)'), ['(4)', '7']);
    assert.deepEqual(run('(handler-case (echo-host) (error () :arity))'), [':ARITY']);
    assert.deepEqual(visits, []);
    assert.deepEqual(run("(handler-case (require :missing) (error () :missing))"), [':MISSING']);
    assert.deepEqual(visits, ['MISSING']);
    s.world.heap.verify();
    if (false) {
      // @ts-expect-error implementation identity is owned by the compiler
      platform.identify('LISP-IMPLEMENTATION-TYPE', 'other');
    }
  } finally { s.close(); }
});

test('module names are case sensitive, dynamically bound, and checked before selecting paths', () => {
  const s = new Session(stress());
  try {
    const show = printer(s.world);
    const run = (text: string) => s.evaluate(text).map(x => show.print(x));
    s.platform().modules(() => { throw Error('unexpected lookup'); });
    assert.deepEqual(run('(let ((*modules* nil)) (provide :ab) (provide "AB") (provide "ab") ' +
      '(values *modules* (require :ab) (require "ab" "absent.lisp")))'), ['("ab" "AB")', 'NIL', 'NIL']);
    assert.deepEqual(run('*modules*'), ['NIL']);
    assert.deepEqual(run('(provide #\\A) (provide (make-array 2 :element-type \'character :initial-contents "AB" :fill-pointer 1)) *modules*'), ['("A")']);
    s.world.heap.collect();
    s.world.heap.verify();
  } finally { s.close(); }
});

test('REQUIRE calls the same machine LOAD in path order, retaining pending paths through collection', () => {
  const w = stress(), m = new Machine(w), h = w.heap;
  const platform = new Platform(new Streams(w, m));
  const seen: string[] = [];
  h.scope(keep => {
    const paths = keep(h.scope(tmp =>
      h.cons(tmp(h.string('second.lisp')), h.cons(h.string('third.lisp'), w.nil))));
    m.define('LOAD', 1, ([x]) => {
      seen.push(h.text(x));
      if (seen.length === 2) h.set(paths, 1, w.nil);
      h.collect();
      return [w.t];
    });
    const name = w.keyword('SAMPLE');
    platform.modules(x => x === 'SAMPLE' ? ['first.lisp'] : undefined);
    m.call(w.cl('REQUIRE'), [name]);
    m.call(w.cl('REQUIRE'), [name, paths]);
    m.call(w.cl('REQUIRE'), [name, h.string('fourth.lisp')]);
    assert.deepEqual(seen, ['first.lisp','second.lisp','third.lisp','fourth.lisp']);
  });
  h.verify();
  m.close();
});

test('the clock and scheduler share exact microsecond units without sampling on inspection', () => {
  const s = new Session(stress());
  try {
    const show = printer(s.world);
    const run = (text: string) => s.evaluate(text).map(x => show.print(x));
    assert.deepEqual(run('(values (integerp (get-universal-time)) (integerp (get-internal-real-time)) ' +
      '(integerp (get-internal-run-time)) (sleep 0))'), ['T','T','T','NIL']);
    const reads: string[] = [], delays: bigint[] = [];
    let unix = 0n;
    const platform = s.platform().clock('unix', () => { reads.push('unix'); return unix; })
      .clock('elapsed', () => { reads.push('elapsed'); return 9n; })
      .clock('cpu', () => { reads.push('cpu'); return 3n; }).delay(us => { delays.push(us); });
    platform.describe();
    platform.help();
    assert.deepEqual(reads, []);
    assert.deepEqual(run('(values internal-time-units-per-second (get-universal-time) ' +
      '(get-internal-real-time) (get-internal-run-time))'), ['1000000', '2208988800', '9', '3']);
    assert.deepEqual(reads, ['unix', 'elapsed', 'cpu']);
    assert.deepEqual(run('(get-decoded-time)'), ['0','0','0','1','1','1970','3','NIL','0']);
    assert.deepEqual(run('(values (encode-universal-time 0 0 0 1 1 20) (encode-universal-time 0 0 0 1 1 19))'),
      run('(values (encode-universal-time 0 0 0 1 1 1920) (encode-universal-time 0 0 0 1 1 2019))'));
    unix = -1n;
    assert.deepEqual(run('(get-universal-time)'), ['2208988799']);
    assert.deepEqual(run('(values (sleep 1/3) (sleep 0.125d0) (sleep 0) (sleep 1/1000000000))'),
      ['NIL','NIL','NIL','NIL']);
    for (const call of ['(sleep -1)', '(sleep -1/3)', '(sleep -0.5d0)', '(encode-universal-time 0 0 0 29 2 2100)',
      '(encode-universal-time 0 0 0 1 1 -1)', '(decode-universal-time 0 25)', '(decode-universal-time 0 1/7)',
      '(encode-universal-time 0 0 0 1 1 1900 -1)']) {
      assert.deepEqual(run(`(handler-case ${call}
         (type-error (e) (typep (type-error-datum e) (type-error-expected-type e))))`), ['NIL'], call);
    }
    assert.deepEqual(delays, [333334n,125000n,0n,1n]);
    assert.deepEqual(run('(decode-universal-time 0 1/3600)'), ['59','59','23','31','12','1899','6','NIL','1/3600']);
    assert.deepEqual(run('(decode-universal-time 0 -11/2)'), ['0','30','5','1','1','1900','0','NIL','-11/2']);
    assert.deepEqual(run('(decode-universal-time (encode-universal-time 59 59 23 29 2 2000 -11/2) -11/2)'),
      ['59','59','23','29','2','2000','1','NIL','-11/2']);
    assert.deepEqual(run('(handler-case (encode-universal-time 0 0 0 29 2 2100) (type-error () :invalid))'), [':INVALID']);
    const year = '12000000000000000000000'; // exact multiple of the Gregorian cycle
    assert.deepEqual(run('(decode-universal-time (encode-universal-time 59 59 23 29 2 ' + year + ' 24) 24)'),
      ['59','59','23','29','2',year,'1','NIL','24']);
    s.world.heap.verify();
  } finally { s.close(); }
});

test('DRIBBLE follows terminal activity, skips lookahead and replay, and commits on close', () => {
  const s = new Session(stress());
  const storage = memFS();
  const text = (file: string) => new TextDecoder().decode(storage.read(file)!);
  try {
    const show = printer(s.world);
    const run = (source: string) => s.evaluate(source).map(x => show.print(x));
    assert.deepEqual(run('(handler-case (dribble "none") (file-error () :denied))'), [':DENIED']);
    let input: string | undefined = '水z', output = '';
    s.files(memoryFiles(storage)).output(value => { output += value; })
      .input(() => { const chunk = input; input = undefined; return chunk; });
    run('(dribble "one.log")');
    assert.equal(s.platform().describe().dribble, true);
    assert.throws(() => s.platform().assertIdle(), /DRIBBLE/);
    run('(peek-char) (let ((x (read-char))) (unread-char x) (read-char))');
    s.world.heap.collect();
    run('(write-string "A" *terminal-io*) (write-string "B" *error-output*)');
    run('(with-output-to-string (*standard-output*) (write-string "private"))');
    run('(dribble "two.log")');
    assert.equal(text('one.log'), '水AB');
    assert.equal(output, 'AB');
    run('(read-char) (dribble)');
    assert.equal(text('two.log'), 'z');
    s.platform().assertIdle();
    assert.equal(s.describe().streams.openFiles, 0);
    const repl = new Repl(s);
    const lines: string[] = [];
    run('(dribble "one.log")');
    repl.submit('(+ 2', line => lines.push(line));
    repl.submit(' 3)', line => lines.push(line));
    assert.deepEqual(lines, ['5']);
    s.world.heap.verify();
  } finally { s.close(); }
  assert.equal(text('one.log'), '水AB(+ 2\n 3)\n5\n');
  assert.equal(s.platform().describe().dribble, false);
});

test('APROPOS searches accessible identities and writes binding information to dynamic standard output', () => {
  const s = new Session(stress());
  try {
    const show = printer(s.world);
    const run = (source: string) => s.evaluate(source).map(x => show.print(x));
    run('(defun probe-target () 42) (defvar probe-target :value)');
    const result = run(`(let* ((src (make-package "SEARCH-SRC" :use nil))
                              (alt (make-package "SEARCH-ALT" :use nil))
                              (x (intern "Probe-Target" src)))
                         (export x src) (use-package src alt)
                         (values (length (apropos-list "prObE-tArGet"))
                                 (count x (apropos-list "probe-target"))
                                 (eq x (car (apropos-list :probe-target alt)))
                                 (equal (apropos-list "probe-target" :cl-user) '(probe-target))))`);
    // CL-USER, SEARCH-SRC and the keyword that the reader interned above.
    assert.deepEqual(result, ['3', '1', 'T', 'T']);
    assert.deepEqual(run('(with-output-to-string (*standard-output*) (apropos "target" :cl-user))')
      .map(x => x.includes('PROBE-TARGET [function] [variable]')), [true]);
    assert.deepEqual(run('(apropos "probe-target" :cl-user)'), []);
    assert.deepEqual(run('(handler-case (apropos-list "abc" :unknown-package) (package-error () :missing))'), [':MISSING']);
    s.world.heap.verify();
  } finally { s.close(); }
});

test('ROOM and DISASSEMBLE read actual runtime counts and verified code with source locations', () => {
  const s = new Session(stress());
  try {
    const text = (source: string) => s.world.heap.text(s.evaluate('(with-output-to-string (*standard-output*) ' + source + ')')[0]);
    const minimal = text('(room nil)'), normal = text('(room)'), verbose = text('(room t)');
    assert.match(minimal, /Heap: \d+ \/ \d+ words/);
    assert.doesNotMatch(minimal, /GC:/);
    assert.match(normal, /GC: \d+ collections/);
    assert.doesNotMatch(normal, /Code:/);
    assert.match(verbose, /Code: \d+ programs/);
    s.evaluate('(defun show-code (x) (+ 7 x))', 'origin.lisp');
    const code = text("(disassemble 'show-code)");
    assert.match(code, /Verified bytecode SHOW-CODE/);
    assert.match(code, /literal index=\d+ 7/);
    assert.match(code, /origin.lisp:\d+-\d+/);
    assert.match(code, /call count=2/);
    assert.match(text("(disassemble '(lambda (y) (if y 1 2)))"), /branch pc=\d+/);
    assert.match(text("(disassemble (let ((x 8)) (lambda () x)))"), /captures \[\d+=X\]/);
    assert.match(text("(disassemble '(setf car))"), /Host function .*CAR/);
    assert.match(text("(disassemble #'list)"), /Host function LIST/);
    s.world.heap.verify();
  } finally { s.close(); }
});

test('INSPECT navigates and updates a live object through the query stream and regular SETF functions', () => {
  const s = new Session(stress());
  try {
    const [result, screen] = s.evaluate(`
      (defclass inspect-item () ((data :initform (vector (list 8 9)))))
      (let ((obj (make-instance 'inspect-item)) (out (make-string-output-stream)))
        (with-input-from-string (in "? (:slot data) 0 :cdr (:set :car 42) :car :up :up :up (:set 0 (:ok)) :quit")
          (let ((*query-io* (make-two-way-stream in out))) (inspect obj)))
        (values (slot-value obj 'data) (get-output-stream-string out)))`);
    assert.equal(printer(s.world).print(result), '#((:OK))');
    const log = s.world.heap.text(screen);
    assert.match(log, /Inspect fields with/);
    assert.match(log, /inspect> /);
    assert.match(log, /42  \[/);
    s.evaluate('(let ((x (list 1))) (setf (cdr x) x) (inspect x))'); // EOF, cyclic object
    s.world.heap.verify();
  } finally { s.close(); }
});

test('multiple-value arguments read the original packet width, skipping missing elements', t => {
  const s = new Session(), w = s.world, h = w.heap;
  t.after(() => s.close());
  let reads = 0;
  s.platform().install(w.intern('HOST-WORDS'), 0, () => {
    const words = [h.integer(1n), h.integer(2n), h.integer(3n)];
    Object.defineProperty(words, 0, { get() {
      reads++;
      delete words[1];
      words.push(h.integer(4n));
      return h.integer(1n);
    } });
    return words;
  });
  const packet = s.evaluate("(multiple-value-call #'values (values) (host-words) (values 5 6))");
  assert.deepEqual(packet, [1n, 3n, 5n, 6n].map(n => h.integer(n)));
  assert.equal(reads, 1);
});

test('caller packets remain roots while a host mutates its private arguments and reenters Lisp', t => {
  const s = new Session(stress()), w = s.world, h = w.heap;
  t.after(() => s.close());
  s.platform().install(w.intern('VISIT-PAIR'), 2, (args, call) => {
    const [fn, pair] = args;
    args.length = 0;
    h.collect();
    const visit = call.callback(fn, () => [pair]);
    assert.equal(visit(), 0);
    h.collect();
    return [h.get(pair, 0)];
  });
  const fn = "(lambda (p) (setf (car p) (1+ (car p))) nil)";
  assert.deepEqual(s.evaluate(`(visit-pair ${fn} (list 41))`), [h.integer(42n)]);
  assert.deepEqual(s.evaluate(`(multiple-value-call #'visit-pair (values ${fn} (list 42)))`), [h.integer(43n)]);
  h.verify();
});

test('a host callback retains a pending multiple-value exit until the suspended call resumes', () => {
  const s = new Session(stress()), w = s.world, h = w.heap;
  const seen: number[] = [];
  try {
    const host = s.platform().install(w.intern('VISIT'), 1, ([fn], call) => {
      const visit = call.callback(fn, ([text]: [string], keep) => [keep(h.string(text))]);
      if (false) {
        // @ts-expect-error callback conversion requires one string argument
        visit(10);
      }
      const stop = visit('row');
      const { activeCalls, retainedCallbacks } = host.describe();
      assert.equal(activeCalls, retainedCallbacks);
      seen.push(activeCalls);
      assert.throws(() => host.assertIdle(), /host call/);
      h.collect(); // callback has already returned, its transfer has not reached the unwinder
      return [h.integer(BigInt(stop))];
    });
    const show = printer(w);
    const run = (src: string) => s.evaluate(src).map(x => show.print(x));
    assert.deepEqual(run(`(catch 'done
      (visit (lambda (a)
        (visit (lambda (b) (throw 'done (values (list a b) (list b a))))))))`),
      ['("row" "row")','("row" "row")']);
    assert.deepEqual(seen, [2, 1]);
    assert.deepEqual(run('(values (visit (constantly nil)) (visit (constantly t)))'), ['0','1']);
    host.assertIdle();
    assert.equal(host.describe().retainedCallbacks, 0);
    h.verify();
  } finally { s.close(); }
});

test('opaque resources are scoped by the releasing host, including collection and teardown', () => {
  const s = new Session(stress()), w = s.world, h = w.heap;
  const released: bigint[] = [];
  const dispose = (data: bigint) => { released.push(data); };
  try {
    const host = s.platform()
      .install(w.intern('RESERVE'), 1, ([value], call) => [call.own(dispose, h.integerValue(value))])
      .install(w.intern('FETCH'), 1, ([key], call) => [h.integer(call.borrow(dispose, key))])
      .install(w.intern('RETIRE'), 1, ([key], call) => { call.close(dispose, key); return []; })
      .install(w.intern('OTHER'), 1, ([key], call) => { call.close(() => {}, key); return []; });
    const show = printer(w);
    const run = (src: string) => s.evaluate(src).map(x => show.print(x));
    assert.deepEqual(run('(defvar *key* (reserve 1)) (fetch *key*)'), ['1']);
    h.collect();
    assert.throws(() => host.assertIdle(), /foreign handle/);
    assert.deepEqual(run('(handler-case (other *key*) (error () :wrong))'), [':WRONG']);
    run('(retire *key*)');
    assert.deepEqual(run('(handler-case (fetch *key*) (error () :closed))'), [':CLOSED']);
    run('(progn (reserve 2) nil)');
    h.collect();
    host.assertIdle();
    assert.deepEqual(released, [1n,2n]);
    run('(setf *key* (reserve 3)) nil');
    assert.equal(host.describe().openHandles, 1);
    h.verify();
  } finally { s.close(); }
  assert.deepEqual(released, [1n,2n,3n]);
});

test('home is a purely virtual pathname and ED delegates only to the granted in-memory editor', () => {
  const s = new Session(stress());
  let bytes: Uint8Array;
  try {
    const show = printer(s.world), host = s.platform();
    const run = (source: string) => s.evaluate(source).map(x => show.print(x));
    assert.deepEqual(run('(namestring (user-homedir-pathname))'), ['"/"']);
    assert.deepEqual(run('(handler-case (ed) (error () :no-editor))'), [':NO-EDITOR']);
    assert.equal(host.describe().editor, false);
    assert.throws(() => host.home('local'), /absolute home directory/);
    assert.throws(() => host.home('/../'), /leaves the file system root/);
    assert.throws(() => host.home('/*/'), /concrete directory/);
    const buffers = new Map<string, string>();
    let current = 'scratch', calls = 0;
    host.home('/account/./work/../src').editor(target => {
      calls++;
      assert.equal(host.describe().activeCalls, 1);
      assert.throws(() => host.assertIdle(), /host call is active/);
      s.world.heap.collect();
      if (target !== s.world.nil) current = show.print(target);
      buffers.set(current, (buffers.get(current) ?? '') + '.');
    });
    const description = host.describe();
    assert.equal(description.home, '/account/src/');
    assert.equal(description.editor, true);
    assert.deepEqual(run(`(let ((p (user-homedir-pathname :unspecific)))
       (values (namestring p) (pathname-name p) (pathname-type p) (pathname-version p)
               (user-homedir-pathname "elsewhere")
               (user-homedir-pathname '("other" "system"))))`),
      ['"/account/src/"', 'NIL', 'NIL', 'NIL', 'NIL', 'NIL']);
    assert.deepEqual(run(`(handler-case (open (merge-pathnames "file" (user-homedir-pathname)))
       (file-error () :denied))`), [':DENIED']);
    assert.deepEqual(run('(handler-case (ed "no" nil) (program-error () :arity))'), [':ARITY']);
    assert.deepEqual(run('(handler-case (ed 17) (type-error () :type))'), [':TYPE']);
    assert.equal(calls, 0);
    assert.deepEqual(run(`(values (ed) (ed "sample.lisp") (ed nil) (ed #p"nested.lisp")
                            (ed 'report-value) (ed '(setf report-value)))`),
      ['NIL', 'NIL', 'NIL', 'NIL', 'NIL', 'NIL']);
    assert.deepEqual([...buffers], [['scratch','.'],['"sample.lisp"','..'],['#P"nested.lisp"','.'],
      ['REPORT-VALUE','.'],['(SETF REPORT-VALUE)','.']]);
    host.assertIdle();
    bytes = s.image().save();
    host.editor().home();
    assert.deepEqual(run('(handler-case (ed) (error () :no-editor))'), [':NO-EDITOR']);
    assert.equal(host.describe().home, '/');
  } finally { s.close(); }
  const fresh = restore(bytes);
  try {
    assert.equal(fresh.platform().describe().home, '/');
    assert.equal(fresh.platform().describe().editor, false);
  } finally { fresh.close(); }
  let used = false;
  const granted = restore(bytes, world => world.platform().home('/resumed/').editor(() => { used = true; }));
  try {
    granted.evaluate('(ed)');
    assert(used);
    assert.equal(granted.platform().describe().home, '/resumed/');
  } finally { granted.close(); }
});
