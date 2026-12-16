import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, printer, reader, Session, World } from '../src/index.ts';
import { arrayDimensionLimit, arrayInfo, arrayRankLimit, makeArray } from '../src/world/arrays.ts';

function stress() { return new World(new Heap({ stress: true, verify: true })); }

function check(...examples: [string, string[]][]) {
  const session = new Session(stress()), output = printer(session.world);
  try {
    for (const [source, expected] of examples) {
      const values = session.evaluate(source, 'array-integration.lisp');
      session.world.heap.collect();
      assert.deepEqual(values.map(x => output.print(x)), expected, source);
    }
  } finally { session.close(); }
}

test('ranked literals infer missing dimensions and preserve shared contents through reader, printer and file', () => {
  const source = new Session(stress()), target = new Session(stress());
  const print = printer(target.world);
  try {
    for (const [form, spelling, shape] of [
      ['#0A42', '#0A42', []],
      ['#1A#*0101', '#(0 1 0 1)', [4]],
      ['#2a("ab" "cd")', String.raw`#2A((#\a #\b) (#\c #\d))`, [2, 2]],
      ['#3A(((1) (2)) ((3) (4)))', '#3A(((1) (2)) ((3) (4)))', [2, 2, 1]],
      ['#3A(() ())', '#3A(() ())', [2, 0, 0]],
      ['#2A()', '#2A()', [0, 0]],
      ['#3=#0A#3#', '#1=#0A#1#', []],
      ['#1=#2A((#1# #2=(X)) (#2# #1#))', '#1=#2A((#1# #2=(X)) (#2# #1#))', [2, 2]],
    ] as const) {
      const file = source.compile("'" + form);
      const [value] = target.load(file);
      target.world.heap.collect();
      assert.deepEqual(arrayInfo(target.world.heap, value)?.dimensions, shape);
      assert.equal(print.print(value), spelling);
      assert.equal(print.print(target.evaluate(spelling)[0]), spelling);
    }
  } finally { source.close(); target.close(); }
});

test('the largest supported rank round-trips a nonempty literal at the reader boundary', () => {
  const w = stress(), rank = arrayRankLimit - 1;
  const source = '#' + rank + 'A' + '('.repeat(rank) + 'X' + ')'.repeat(rank);
  const input = reader(w, source);
  try {
    const value = input.read()!.value;
    w.heap.collect();
    const a = arrayInfo(w.heap, value)!;
    assert.deepEqual(a.dimensions, Array(rank).fill(1));
    assert.equal(a.totalSize, 1);
    assert.equal(printer(w).print(value), source);
    assert.equal(input.read(), undefined);
  } finally { input.close(); }
});

test('the reader bounds label-driven expansion before allocating rectangular storage', () => {
  const w = stress();
  for (const [source, message] of [
    ['#2A((1 2)(3))', /initial contents/],
    ['#256A()', /rank/],
    // One row consumes half the implicit padding allowance. Three rows
    // would expand to more than one page of tagged words via a short label.
    ['#2A(#1=#4096(0) #1# #1#)', /array padding budget/],
  ] as const) {
    const input = reader(w, source);
    assert.throws(() => input.read(), message);
    input.close();
    assert.equal(w.heap.collect().objects, 0);
  }
});

test('a zero-size array cannot expand a small descriptor past the Lisp string limit', () => {
  const w = stress(), out = printer(w);
  assert.equal(out.print(makeArray(w, [2, 3, 0], 'T')), '#3A((() () ()) (() () ()))');
  const huge = makeArray(w, [arrayDimensionLimit - 1, 0], 'T');
  assert.throws(() => out.print(huge), /string length limit/);
});

test('element upgrading, wildcard rank and physical dimensions agree across predicates and constructors', () => {
  check(
    [`(let ((v (make-array 3 :fill-pointer 1 :initial-contents '(1 2 3))))
         (values (typep v '(vector t 1)) (typep v '(vector t 3)) (typep v '(array * 1))
                 (typep v 'simple-array) (typep v 'sequence) (equalp v #(1)) (equalp v #(1 2 3))))`,
      ['NIL', 'T', 'T', 'NIL', 'T', 'T', 'NIL']],
    [`(let ((a (make-array '(2 3) :element-type '(unsigned-byte 1) :initial-element 0)))
         (values (typep a '(simple-array bit (2 *))) (typep a '(array t (* *))) (typep a '(array * 2))
                 (typep a '(array (mod 2) (2 3))) (vectorp a) (typep a 'sequence)
                 (typep a '(array * (2 3 1))) (typep a '(array * 18446744073709551616))
                 (array-element-type a)))`, ['T', 'NIL', 'T', 'T', 'NIL', 'NIL', 'NIL', 'NIL', 'BIT']],
    [`(mapcar #'upgraded-array-element-type
        '(nil (integer (-1) (2)) (integer -1 1) (or bit (integer 0 0)) (and character bit)
              standard-char (member 0 1) (member 0 2) (unsigned-byte 8)))`,
      ['(NIL BIT T BIT NIL CHARACTER BIT (UNSIGNED-BYTE 8) (UNSIGNED-BYTE 8))']],
    [`(let ((v (make-array 0 :element-type nil)))
         (values (typep v '(simple-array nil (0))) (typep v 'simple-vector) (array-element-type v)
                 (stringp v) (bit-vector-p v) (equal v "")))`, ['T', 'NIL', 'NIL', 'T', 'NIL', 'T']],
    [`(values (typep #0A42 '(array t ())) (typep #0A42 '(array * 0))
              (typep #0A42 'vector) (typep #1A(A B) '(simple-vector 2)))`, ['T', 'T', 'NIL', 'T']]);
});

test('logical text reaches mutation, integer parsing, name lookup, formatting and condition reports', () => {
  check(
    [String.raw`(let* ((b (copy-seq "xa🦉z!"))
                        (s (make-array 3 :element-type 'character :displaced-to b
                                         :displaced-index-offset 1 :fill-pointer 2)))
      (values (char s 2) (elt s 1) (stringp s) (simple-string-p s) (typep s '(string 3))
              (string= s "a🦉") (eq (string s) s) (nstring-upcase s) b
              (equal s "A🦉") (equalp s "a🦉")
              (with-output-to-string (out) (write-string s out :start 1))))`,
      ['#\\z', '#\\🦉', 'T', 'NIL', 'T', 'T', 'T', '"A🦉"', '"xA🦉z!"', 'T', 'T', '"🦉"']],
    [`(flet ((prefix (s n) (make-array (length s) :element-type 'character :initial-contents s :fill-pointer n)))
         (values (parse-integer (prefix "0123xx" 4))
                 (symbol-name (make-symbol (prefix "ALPHAZZ" 5)))
                 (find-symbol (prefix "CARZZ" 3) (prefix "CLXX" 2))
                 (format nil (prefix "~Aextra" 2) 4)
                 (handler-case (error (prefix "bad ~A?" 6) 9)
                   (simple-error (e) (princ-to-string e)))))`,
      ['123', '"ALPHA"', 'CAR', '"4"', '"bad 9"']]);
});

test('logical equality and visible printing disregard inactive references but preserve content cycles', () => {
  check(
    [`(let* ((v (make-array 4 :fill-pointer 2 :initial-contents '(1 2 3 4)))
             (u (make-array 2 :displaced-to v)))
         (setf (aref v 2) v)
         (values v (equalp u v) (equal v u) (equalp v #(1.0 2))
                 (equalp v #2A((1 2))) (equalp #2A((1 2)) #2A((1)(2)))))`,
      ['#(1 2)', 'T', 'NIL', 'T', 'NIL', 'NIL']],
    [`(let ((a (make-array '(1 1))) (b (make-array '(1 1) :adjustable t)))
          (setf (aref a 0 0) a (aref b 0 0) b)
          (values (equalp a b) (equal a b) a b))`, ['T', 'NIL', '#1=#2A((#1#))', '#1=#2A((#1#))']]);
});

test('bound callback captures survive collections without adding permanent host procedures', () => {
  const session = new Session(stress()), output = printer(session.world);
  try {
    const before = session.describe().primitives;
    session.evaluate(`(defparameter *pred* (complement (lambda (x) (values (oddp x) t))))
      (defparameter *const* (constantly (list 7 8)))`);
    session.world.heap.collect();
    const values = session.evaluate(`(dotimes (i 8) (constantly (list i)))
      (values (funcall *const* 1 2 3) (funcall *pred* 2)
              (funcall *pred* 3) (funcall (complement (lambda () (values))))
              (funcall (complement (complement #'oddp)) 1))`);
    assert.deepEqual(values.map(x => output.print(x)), ['(7 8)', 'T', 'NIL', 'T', 'T']);
    assert.equal(session.describe().primitives, before);
  } finally { session.close(); }
});

test('the bit array operations cover all Boolean inputs and write full logical shapes', () => {
  // Columns are (0,0), (0,1), (1,0), (1,1). These observations do not
  // depend on the BOOLE selectors or the integer representation.
  const cases = {
    AND: '0001', ANDC1: '0100', ANDC2: '0010', EQV: '1001', IOR: '0111', NAND: '1110',
    NOR: '1000', ORC1: '1101', ORC2: '1011', XOR: '0110', NOT: '1100',
  };
  const s = new Session(stress()), out = printer(s.world);
  try {
    for (const [name, answer] of Object.entries(cases)) {
      const op = 'bit-' + name + ' a ' + (name === 'NOT' ? '' : 'b ');
      const source = `(let* ((a (copy-seq #*0011)) (b #*0101)
                            (c (${op})) (d (make-array 4 :element-type 'bit :fill-pointer 0)))
                       (values c (not (eq c a)) (eq (${op}d) d) (fill-pointer d)
                               (equal (${op}t) c) (equal a c)
                               (progn (setf (fill-pointer d) 4) d)))`;
      assert.deepEqual(s.evaluate(source).map(x => out.print(x)),
        ['#*' + answer, 'T', 'T', '0', 'T', 'T', '#*' + answer], name);
    }
    assert.throws(() => s.evaluate(`(bit-xor #*11 (make-array '(1 2) :element-type 'bit))`), /dimensions/);
  } finally { s.close(); }
  check(
    [`(let* ((b (copy-seq #*00110))
             (v (make-array 4 :element-type 'bit :displaced-to b :fill-pointer 1))
             (u (make-array 4 :element-type 'bit :displaced-to b :displaced-index-offset 1)))
         (values (eq u (bit-not v u)) b v))`, ['T', '#*01100', '#*0']],
    [`(let ((m (make-array '(2 2) :element-type 'bit :initial-contents '(#*01 #*10)))
            (x (make-array nil :element-type 'bit :initial-element 0)))
         (values (bit-not m) (eq x (bit-not x t)) (sbit x)))`, ['#2A((1 0) (0 1))', 'T', '1']]);
});

test('the empty element type permits empty strings without introducing a readable NIL element', () => {
  check([`(let* ((s (make-string 0 :element-type nil))
                  (v (make-array 5 :element-type nil :fill-pointer 0))
                  (sym (make-symbol s)))
             (values (array-element-type s) (stringp v) (simple-string-p s)
                     (typep s 'base-string) (string= s "") (string-equal v "")
                     (eq v (string v)) (symbol-name sym) (string-upcase s)
                     (eq (intern s) (intern "")) (equal (copy-seq s) "")))`,
    ['NIL', 'T', 'T', 'NIL', 'T', 'T', 'T', '""', '""', 'T', 'T']],
    [`(let ((s (make-array 2 :element-type nil)))
        (values (stringp s) (length s)
                (handler-case (char s 0) (error () :unreadable))))`, ['T', '2', ':UNREADABLE']]);
});
