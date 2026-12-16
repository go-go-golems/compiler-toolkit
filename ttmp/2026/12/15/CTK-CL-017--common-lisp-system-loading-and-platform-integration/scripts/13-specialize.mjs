// Isolate the two type decisions made by Flexi Streams in input.lisp
// and output.lisp without requiring a second ASDF bootstrap.
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
const s = new Session();
try {
  const p = printer(s.world);
  const shown = s.evaluate(`(deftype octet () '(unsigned-byte 8))
    (let ((bytes (make-array 3 :element-type 'octet :initial-contents '(0 128 255))))
      (values (array-element-type bytes) (type-of bytes)
              (typep bytes '(and vector (not string) (not (vector t))))
              (subtypep (array-element-type bytes) 'integer)
              (typep bytes '(vector octet)) (typep #() '(vector octet))
              (handler-case (setf (aref bytes 1) 256) (type-error () :outside))))`)
    .map(x => p.print(x));
  console.log('octet proof', shown);
  assert.deepEqual(shown, ['(UNSIGNED-BYTE 8)', '(SIMPLE-ARRAY (UNSIGNED-BYTE 8) (3))',
    'T','T','T','NIL',':OUTSIDE']);
} finally { s.close(); }
