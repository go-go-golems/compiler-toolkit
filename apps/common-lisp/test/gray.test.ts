import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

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
