import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { nodeFiles } from '../src/node-files.ts';
import { Paths, memoryFiles } from '../src/world/files.ts';
import { Heap, type Word } from '../src/world/heap.ts';
import { unpack } from '../src/world/list.ts';
import { Machine } from '../src/world/machine.ts';
import { pathnameText } from '../src/world/pathnames.ts';
import { printer } from '../src/world/printer.ts';
import { Session } from '../src/world/session.ts';
import { Streams } from '../src/world/streams.ts';
import { World } from '../src/world/world.ts';

const stress = () => new World(new Heap({ stress: true, verify: true }));

for (const kind of ['linux', 'memory']) test(kind + ' VM file operations preserve path, default and stream semantics', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-file-ops-'));
  const storage = memFS(), provider = kind === 'memory' ? memoryFiles(storage) : nodeFiles(tmp);
  const w = stress(), h = w.heap, m = new Machine(w), streams = new Streams(w, m);
  const service = new Paths(w, m, streams);
  try {
    h.scope(keep => {
      const s = (x: string) => keep(h.string(x)), k = (x: string) => w.keyword(x);
      const call = (name: string, ...args: Word[]) => m.call(w.cl(name), args);
      const file = s('src/a.txt'), dir = k('DIRECTION'), policy = k('IF-EXISTS'), output = k('OUTPUT');
      const open = (...args: Word[]) => keep(call('OPEN', file, ...args)[0]);
      assert.throws(() => open(), /no file system/);
      service.files(provider);
      assert.deepEqual(call('PROBE-FILE', file), [w.nil]);
      assert.throws(() => call('OPEN', s('../outside')), /root/);
      assert.throws(() => call('OPEN', s('*.txt')), /wild/);
      assert.equal(open(dir, k('PROBE')), w.nil);
      assert.deepEqual(call('ENSURE-DIRECTORIES-EXIST', file), [file, w.t]);
      assert.deepEqual(call('ENSURE-DIRECTORIES-EXIST', file), [file, w.nil]);
      assert.throws(() => open(dir, output, policy, k('APPEND')), /does not exist/);
      assert.throws(() => open(dir, output, k('EXTERNAL-FORMAT'), k('UNKNOWN')), /UTF-8/);
      assert.deepEqual(call('PROBE-FILE', file), [w.nil]);
      const out = open(dir, output);
      streams.write(out, 'a😀');
      streams.finish(out);
      streams.close(out);
      h.collect();
      assert.equal(pathnameText(w, call('PATHNAME', out)[0]), 'src/a.txt');
      assert.equal(pathnameText(w, call('TRUENAME', out)[0]), '/src/a.txt');
      assert.equal(open(dir, output, policy, w.nil), w.nil);
      const probe = open(dir, k('PROBE'));
      assert.equal(streams.isOpen(probe), false);
      assert.equal(pathnameText(w, call('PATHNAME', probe)[0]), 'src/a.txt');
      assert.equal(h.kind(call('FILE-WRITE-DATE', file)[0]), 'fixnum');
      if (kind === 'linux') assert.equal(h.kind(call('FILE-AUTHOR', file)[0]), 'string');
      const update = open(dir, k('IO'), policy, k('APPEND'));
      assert.equal(streams.position(update), 5);
      streams.write(update, 'z');
      assert.ok(streams.seek(update, 0));
      assert.equal(streams.take(update), 'a');
      assert.equal(streams.take(update), '😀');
      assert.equal(streams.take(update), 'z');
      assert.equal(streams.take(update), undefined);
      streams.close(update);
      if (kind === 'memory') assert.deepEqual(storage.read('src/a.txt'), new TextEncoder().encode('a😀z'));
      const abort = open(dir, output, policy, k('SUPERSEDE'));
      streams.write(abort, 'discard');
      streams.close(abort, true);
      const check = open();
      assert.equal(streams.take(check), 'a');
      streams.close(check);
      const [dest, previous, next] = call('RENAME-FILE', file, s('part'));
      assert.deepEqual([dest, previous, next].map(x => pathnameText(w, x)), ['src/part.txt', '/src/a.txt', '/src/part.txt']);
      assert.deepEqual(call('PROBE-FILE', file), [w.nil]);
      const sub = s('src/d/e/second.txt');
      call('ENSURE-DIRECTORIES-EXIST', sub);
      const second = keep(call('OPEN', sub, dir, output)[0]);
      streams.close(second);
      const names = (expr: string) => unpack(w, call('DIRECTORY', s(expr))[0]).map(x => pathnameText(w, x)).sort();
      assert.deepEqual(names('src/**/*.txt'), ['/src/d/e/second.txt', '/src/part.txt']);
      assert.deepEqual(names('/src/*.txt'), ['/src/part.txt']);
      assert.deepEqual(call('DELETE-FILE', sub), [w.t]);
      assert.deepEqual(names('src/**/*.txt'), ['/src/part.txt']);
      assert.equal(streams.describe().openFiles, 0);
    });
  } finally {
    streams.dispose();
    m.close();
    provider.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('compiled pathname literals and FILE-ERROR payloads remain usable with a newly installed provider', () => {
  const source = new Session(stress()), target = new Session(stress());
  const provider = memoryFiles(memFS({ 'work/t.lisp': 'hello' }));
  try {
    const output = printer(target.world);
    const run = (form: string) => target.evaluate(form).map(x => output.print(x));
    const file = source.compile(`(let ((p #P"work/t.lisp"))
      (values (pathnamep p) (namestring p) (equal p (pathname "work/t.lisp"))
              (= (sxhash p) (sxhash (pathname "work/t.lisp")))))`, 'pathname.lisp');
    assert.deepEqual(target.load(file).map(x => output.print(x)), ['T', '"work/t.lisp"', 'T', 'T']);
    assert.deepEqual(run(`(handler-case (probe-file "work/t.lisp")
      (file-error (e) (namestring (file-error-pathname e))))`), ['"work/t.lisp"']);
    target.files(provider);
    assert.deepEqual(run(`(progn (setf (logical-pathname-translations "SRC") '(("**;*.*.*" "/work/**/*.*")))
      (namestring (probe-file #P"SRC:T.LISP.1")))`), ['"/work/t.lisp"']);
    assert.deepEqual(run(`(let ((*default-pathname-defaults* #P"/work/"))
      (values (namestring (truename "t.lisp")) (probe-file "missing.txt")))`), ['"/work/t.lisp"', 'NIL']);
    target.files();
    assert.deepEqual(run(`(handler-case (open "work/t.lisp") (file-error () :no-provider))`), [':NO-PROVIDER']);
  } finally { source.close(); target.close(); provider.close(); }
});

test('a logical rename preserves its requested host and reports both physical truenames', () => {
  const memory = memFS(), provider = memoryFiles(memory), s = new Session(stress()).files(provider);
  try {
    const out = printer(s.world);
    const run = (form: string) => s.evaluate(form).map(x => out.print(x));
    run(`(setf (logical-pathname-translations "DATA") '(("**;*.*.*" "/data/**/*.*")))`);
    run(`(ensure-directories-exist "DATA:X.TXT")`);
    assert.deepEqual(run(`(with-open-file (s "DATA:X.TXT" :direction :output)
      (write-string "abc" s) (values :wrote 3))`), [':WROTE', '3']);
    assert.deepEqual(run(`(multiple-value-bind (new old real) (rename-file "DATA:X.TXT" "DATA:Y.TXT")
      (values (typep new 'logical-pathname) (namestring old) (namestring real)
              (<= 0 (file-write-date new) (get-universal-time))))`), ['T', '"/data/x.txt"', '"/data/y.txt"', 'T']);
    assert.deepEqual(run(`(catch :abort (with-open-file (s "DATA:Y.TXT" :direction :output :if-exists :supersede)
      (write-string "not committed" s) (throw :abort :unwound)))`), [':UNWOUND']);
    assert.deepEqual(memory.read('data/y.txt'), new TextEncoder().encode('abc'));
    assert.deepEqual(run(`(handler-case (directory (make-pathname :directory '(:relative :wild-inferiors :back)))
      (file-error () :invalid-directory))`), [':INVALID-DIRECTORY']);
    assert.deepEqual(run(`(handler-case (logical-pathname "DATA:%") (type-error () :invalid))`), [':INVALID']);
    assert.deepEqual(run(`(handler-case (directory (make-pathname :directory '(:absolute :up)))
      (file-error () :bad-root))`), [':BAD-ROOT']);
    assert.deepEqual(run(`(let* ((base #P"/a/b/file.txt")
                                   (relative (make-pathname :defaults base :directory '(:relative "more"))))
                              (values (namestring relative)
                                      (namestring (merge-pathnames relative base))
                                      (namestring (make-pathname :defaults base :directory nil))
                                      (namestring (make-pathname :defaults base :type "lisp"))))`),
      ['"more/file.txt"', '"/a/b/more/file.txt"', '"file.txt"', '"/a/b/file.lisp"']);
    assert.deepEqual(run(`(progn
      (setf (logical-pathname-translations "BUILD") '(("DONE;**;*.*.*" "/out/**/*.*") ("**;*.*.*" "BUILD:DONE;**;*.*.*")))
      (namestring (translate-logical-pathname "BUILD:LIB;FOO.LISP.1")))`), ['"/out/lib/foo.lisp"']);
  } finally { s.close(); provider.close(); }
});
