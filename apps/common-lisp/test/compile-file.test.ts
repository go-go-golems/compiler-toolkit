import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { Heap, memoryFiles, printer, Session, World } from '../src/index.ts';

function fixture() {
  const files = memoryFiles(memFS());
  const s = new Session(new World(new Heap({ stress: true, verify: true }))).files(files);
  const p = printer(s.world);
  return { s, run: (source: string) => s.evaluate(source).map(x => p.print(x)), close() { s.close(); files.close(); } };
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
