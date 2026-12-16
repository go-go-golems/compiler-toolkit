import assert from 'node:assert/strict';
import test from 'node:test';
import '../../../../../../apps/common-lisp/test/streams.test.ts';
import { Session, memoryFiles, printer, formatCompiler } from '@go-go-golems/ctk-common-lisp';
import { memFS } from '@go-go-golems/ctk-run/wasi';


test('README provider, scalar position and inspectable plan', () => {
  const mem = memFS();
  mem.write('words', new TextEncoder().encode('😀αZ'));
  const files = memoryFiles(mem);
  const session = new Session().files(files);
  try {
    const result = session.evaluate(`
      (with-open-file (in "words")
        (values (char-code (read-char in)) (file-position in)
                (format nil "~A" (read-line in))))`);
    const show = printer(session.world);
    assert.deepEqual(result.map(x => show.print(x)), ['128512', '4', '"αZ"']);
    assert.equal(formatCompiler('~{~A~^, ~}').get('plan').body.length, 1);
  } finally {
    session.close();
    files.close();
  }
});

test('project report examples select destinations and consume only the iteration arguments', () => {
  const session = new Session();
  try {
    const show = printer(session.world);
    const run = source => session.evaluate(source).map(x => show.print(x));
    assert.deepEqual(run("(let ((a (make-string-output-stream))\n      (b (make-string-output-stream))\n      (s (make-synonym-stream '*standard-output*)))\n  (let ((*standard-output* a)) (write-string \"a\" s))\n  (let ((*standard-output* b)) (write-string \"b\" s))\n  (values (get-output-stream-string a)\n          (get-output-stream-string b)))"), ['"a"', '"b"']);
    assert.deepEqual(run("(format nil \"~{~A~^, ~}\" '(alpha beta gamma))"), ['"ALPHA, BETA, GAMMA"']);
    const graph = formatCompiler('~{~A~^, ~}');
    const inspected = graph.node('count', ['tokens'], tokens =>
      tokens.filter(token => token.kind === 'directive').length);
    assert.equal(inspected.get('plan').body.length, 1);
    assert.equal(inspected.get('count'), 4);
  } finally { session.close(); }
});
