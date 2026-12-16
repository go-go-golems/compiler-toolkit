import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Session, memoryFiles, native, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

function show(session, source) {
  const p = printer(session.world);
  return session.evaluate(source).map(x => p.print(x));
}

function snapshot() {
  const files = memoryFiles(memFS());
  const s = new Session().files(files);
  try {
    const produced = show(s, `(require :ctk-gray)
      (defclass queued (ctk.gray:fundamental-binary-input-stream)
        ((data :initarg :data :reader queue-data)
         (index :initform 0 :accessor queue-index)))
      (defmethod ctk.gray:stream-read-byte ((stream queued))
        (let ((i (queue-index stream)))
          (if (= i (length (queue-data stream))) :eof
              (progn (incf (queue-index stream)) (aref (queue-data stream) i)))))
      (with-open-file (source "/queued.lisp" :direction :output :if-exists :supersede)
        (write-line "(defparameter *saved-answer* (list *load-pathname* *load-truename* 42))" source))
      (defparameter *pending*
        (with-open-file (in (compile-file "/queued.lisp") :element-type '(unsigned-byte 8))
          (let ((data (make-array (1+ (file-length in)) :element-type '(unsigned-byte 8)
                                 :initial-element 255)))
            (read-sequence data in :start 1)
            (make-instance 'queued :data data))))
      (values (read-byte *pending*) (queue-index *pending*) (boundp '*saved-answer*))`);
    assert.deepEqual(produced, ['255', '1', 'NIL']);
    s.files();
    s.world.heap.collect();
    return s.image().save();
  } finally {
    s.close();
    files.close();
  }
}

function resume(mode, file) {
  // No provider, callback or retained handle is installed in this process.
  const s = restore(readFileSync(file), mode === 'native' ? fresh => fresh.use(native(nativeWindow)) : undefined);
  try {
    s.world.heap.collect();
    const result = show(s, `(values (array-element-type (queue-data *pending*))
      (queue-index *pending*) (boundp '*saved-answer*) (load *pending*) *saved-answer*
      (open-stream-p *pending*) (read-byte *pending* nil :done))`);
    assert.deepEqual(result, ['(UNSIGNED-BYTE 8)', '1', 'NIL', 'T', '(NIL NIL 42)', 'T', ':DONE']);
    s.world.heap.verify();
    assert.equal(s.describe().native.invocations > 0, mode === 'native');
    console.log(JSON.stringify({ mode, arch: process.arch, result }));
  } finally { s.close(); }
}

if (process.argv[2]) resume(process.argv[2], process.argv[3]);
else {
  const dir = mkdtempSync('/tmp/ctk-queued-');
  try {
    const file = dir + '/queue.image';
    const bytes = snapshot();
    writeFileSync(file, bytes);
    console.log('image bytes', bytes.length);
    for (const mode of ['vm', 'native'])
      execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url),
        mode, file], { stdio: 'inherit' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
