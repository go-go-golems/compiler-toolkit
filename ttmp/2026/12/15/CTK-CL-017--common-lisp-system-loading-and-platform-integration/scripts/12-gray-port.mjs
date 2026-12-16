// Apply only to the fixture's private source copies. The archive pin and
// per-file hashes keep this implementation feature branch reproducible.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function grayPort(dir) {
  function edit(name, expected, f) {
    const path = join(dir,'trivial-gray-streams', name + '.lisp');
    const src = readFileSync(path, 'utf8');
    if (createHash('sha256').update(src).digest('hex') !== expected) throw Error('unexpected TGS ' + name);
    writeFileSync(path, f(src));
  }
  edit('package','0a0a0cef0c34f23eb519e3e8339c1c502ac312fea206152ac376925764ff0ac0',
    src => src.replace('(in-package :cl-user)', `(in-package :cl-user)
#+ctk
(eval-when (:compile-toplevel :load-toplevel :execute) (require :ctk-gray))`)
      .replace('#+sbcl :sb-gray', '#+ctk :ctk.gray\n               #+sbcl :sb-gray')
      .replace('#-(or sbcl allegro', '#-(or ctk sbcl allegro'));
  edit('streams','532b59c3e352e215048a50005cf189d587d22effbf8351ce1c08393ca92daa7c',
    src => src + `
#+ctk
(progn
  (defmethod ctk.gray:stream-read-sequence ((s fundamental-input-stream) seq start end)
    (or-fallback (stream-read-sequence s seq start end)))
  (defmethod ctk.gray:stream-write-sequence ((s fundamental-output-stream) seq start end)
    (or-fallback (stream-write-sequence s seq start end)))
  (defmethod ctk.gray:stream-file-position ((s fundamental-stream))
    (stream-file-position s))
  (defmethod (setf ctk.gray:stream-file-position) (value (s fundamental-stream))
    (setf (stream-file-position s) value)))
`);
}
