import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CompiledFile, Heap, Session, World, printer, restore } from '../src/index.ts';
import { frame, unframe } from '../src/world/artifact.ts';
import { imageFormat } from '../src/world/image.ts';
import { fileFormat } from '../src/world/unit-wire.ts';
import { vector } from '../src/world/wire.ts';

function check(s: Session, source: string, expected: string[]) {
  const words = s.evaluate(source);
  s.world.heap.collect();
  const p = printer(s.world);
  assert.deepEqual(words.map(x => p.print(x)), expected);
}

test('octets participate in type upgrading, DEFTYPE and checked assignment under GC stress', t => {
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  t.after(() => s.close());
  check(s, `
    (deftype octet () '(unsigned-byte 8))
    (let ((x (make-array 3 :element-type 'octet :initial-contents '(0 128 255))))
      (values (type-of x) (array-element-type x) (simple-vector-p x)
              (typep x '(and vector (not string) (not (vector t))))
              (subtypep (array-element-type x) 'integer)
              (typep x '(simple-array (integer 0 255) (3))) (typep #(0 128 255) '(vector octet))
              (handler-case (setf (aref x 0) -1) (type-error (c) (type-error-expected-type c)))
              (handler-case (setf (elt x 1) 256) (type-error (c) (type-error-datum c)))
              (equalp x #(0 128 255))))`,
    ['(SIMPLE-ARRAY (UNSIGNED-BYTE 8) (3))','(UNSIGNED-BYTE 8)','NIL','T','T','T','NIL','(UNSIGNED-BYTE 8)','256','T']);
  check(s, `(mapcar #'upgraded-array-element-type
      '(bit (unsigned-byte 2) (mod 256) (integer 0 256) (integer -1 255) (unsigned-byte 16)))`,
    ['(BIT (UNSIGNED-BYTE 8) (UNSIGNED-BYTE 8) T T T)']);
});

test('octet arrays retain specialized storage through adjustment, displacement and sequence copies', t => {
  const s = new Session();
  t.after(() => s.close());
  check(s, `
    (let* ((a (make-array 3 :element-type '(unsigned-byte 8) :adjustable t
                         :initial-contents '(0 1 2) :fill-pointer t))
           (v (make-array 2 :element-type '(integer 0 255) :displaced-to a :displaced-index-offset 1)))
      (vector-push-extend 255 a)
      (replace v '(7 8))
      (values (coerce a 'list) (coerce v 'list) (eq a (array-displacement v))
              (type-of (subseq a 1)) (type-of (copy-seq v))
              (handler-case (write-to-string v :readably t) (print-not-readable () :unreadable))))`,
    ['(0 7 8 255)','(7 8)','T','(SIMPLE-ARRAY (UNSIGNED-BYTE 8) (3))',
      '(SIMPLE-ARRAY (UNSIGNED-BYTE 8) (2))',':UNREADABLE']);
  check(s, `
    (let ((a (make-array '(2 2) :element-type '(mod 256) :initial-contents '((0 1) (2 3)))))
      (values (type-of a) (aref a 1 0)
              (aref (make-array nil :element-type '(mod 256) :initial-element 42))))`,
    ['(SIMPLE-ARRAY (UNSIGNED-BYTE 8) (2 2))','2','42']);
});

test('compiled octet leaves and images preserve shared storage and reject wrong revisions and malformed payloads', t => {
  const c = new Session().readEval(), s = new Session();
  t.after(() => { c.close(); s.close(); });
  const encoded = c.compile(`
    (defvar *bytes* '#.(let ((v (make-array 3 :element-type '(unsigned-byte 8)
                                           :initial-contents '(0 1 255) :fill-pointer 2)))
      (list v (make-array 2 :element-type '(mod 256) :displaced-to v :displaced-index-offset 1))))`).encode();
  const file = CompiledFile.decode(encoded);
  s.load(file);
  const inspect = `(destructuring-bind (a v) *bytes*
    (values (array-element-type v) (length a) (aref a 2) (eq a (array-displacement v))
            (progn (setf (aref v 0) 42) (aref a 1))))`;
  const expected = ['(UNSIGNED-BYTE 8)','2','255','T','42'];
  check(s, inspect, expected);
  const saved = s.image().save();
  const restored = restore(saved);
  t.after(() => restored.close());
  check(restored, inspect, expected);

  const unit = vector(unframe(fileFormat, encoded));
  const image = vector(unframe(imageFormat, saved));
  const row = (records: unknown) => vector(vector(records).find(r => vector(r)[0] === 'octet-vector'));
  assert.throws(() => CompiledFile.decode(frame(fileFormat, ['ctk-cl-core/1', ...unit.slice(1)])), /runtime revision/);
  assert.throws(() => restore(frame('CTK-IMAGE/1', image)), /artifact format/);
  const corruptDescriptor = (table: unknown) => {
    const bytes = row(table);
    // Keep the same length. A BIT leaf can't serve an OCTET descriptor.
    bytes[0] = 'bit-vector';
    bytes[1] = '010';
  };
  const badFile = vector(unframe(fileFormat, encoded)), badImage = vector(unframe(imageFormat, saved));
  corruptDescriptor(badFile[5]);
  corruptDescriptor(badImage[0]);
  assert.throws(() => CompiledFile.decode(frame(fileFormat, badFile)), /incompatible array storage/);
  assert.throws(() => restore(frame(imageFormat, badImage)), /incompatible array storage/);
  for (const n of [-1, 256, 0.5, '1']) {
    vector(row(unit[5])[1])[0] = n;
    vector(row(image[0])[1])[0] = n;
    assert.throws(() => CompiledFile.decode(frame(fileFormat, unit)), /invalid octet/);
    assert.throws(() => restore(frame(imageFormat, image)), /invalid octet/);
  }
});

test('the heap rejects invalid octet words on fill, copy and direct mutation', () => {
  const h = new Heap({ verify: true });
  h.scope(keep => {
    const bytes = keep(h.fromOctets([0, 128, 255]));
    assert.throws(() => h.filled('octet-vector', 2, h.integer(-1n)), /expected an octet/);
    assert.throws(() => h.set(bytes, 0, h.integer(256n)), /expected an octet/);
    assert.throws(() => h.set(bytes, 1, h.character('A')), /expected an octet/);
    assert.throws(() => h.copyStorage(h.filled('vector', 3, 0n), 0, bytes, 0, 3), /matching array storage/);
    assert.deepEqual(h.octets(bytes), [0, 128, 255]);
  });
});

test('a structure with octet vector storage retains its accessor contract on restore', t => {
  const s = new Session();
  t.after(() => s.close());
  s.evaluate(`(defstruct (rgb (:type (vector (unsigned-byte 8)))) (r 0) (g 1) (b 255))
    (defparameter *color* (make-rgb))`);
  const fresh = restore(s.image().save());
  t.after(() => fresh.close());
  check(fresh, `(values (rgb-b *color*) (array-element-type (copy-rgb *color*))
               (handler-case (setf (rgb-r *color*) 256)
                 (type-error (c) (type-error-expected-type c))))`,
    ['255', '(UNSIGNED-BYTE 8)', '(UNSIGNED-BYTE 8)']);
});
