import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';

function fixture(stress = false) {
  const session = new Session(new World(new Heap({ stress, verify: stress })));
  const out = printer(session.world);
  return (source: string) => session.evaluate(source, 'sequences.lisp').map(x => out.print(x));
}

test('bounds refer to active length while ARRAY-DIMENSION and AREF retain physical extent', () => {
  const run = fixture();
  assert.deepEqual(run(`(let* ((v (make-array 5 :initial-contents '(1 2 3 4 5) :fill-pointer 3))
                             (part (subseq v 1)))
    (setf (elt part 0) 900)
    (setf (elt v 0) 7)
    (nreverse v)
    (values (length v) (array-dimension v 0) part (reverse v) (elt v 2) (aref v 3)
            (handler-case (elt v 3) (type-error (c) (type-error-datum c)))))`),
  ['3', '5', '#(900 3)', '#(7 2 3)', '7', '4', '3']);
  assert.deepEqual(run(`(let ((x (list 1 2))) (setf (cdr (cdr x)) x)
    (values (handler-case (length x) (type-error () :cycle))
            (handler-case (reverse '(a . b)) (type-error () :dotted))
            (handler-case (map 'vector #'identity (make-array '(1 2))) (type-error () :rank))))`),
  [':CYCLE', ':DOTTED', ':RANK']);
});

test('overlapping displaced REPLACE and SUBSEQ writers snapshot only the selected range', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(let* ((v (vector 1 2 3 4 5 6))
                             (a (make-array 4 :displaced-to v))
                             (b (make-array 4 :displaced-to v :displaced-index-offset 1)))
    (values (eq b (replace b a)) (copy-seq v)
            (eq b (setf (subseq a 0 3) b))
            (copy-seq v) (eq v (fill v :x :start 2 :end 4)) v))`),
  ['T', '#(1 1 2 3 4 6)', 'T', '#(1 2 3 3 4 6)', 'T', '#(1 2 :X :X 4 6)']);
  assert.deepEqual(run(`(let* ((x (list 0 1 2 3)) (tail (cdr x)))
    (values (eq tail (replace tail x :end2 3)) x))`), ['T', '(0 0 1 2)']);
});

test('construction preserves specialization, shape and fixed lengths across result operators', () => {
  const run = fixture();
  assert.deepEqual(run(String.raw`(values (make-list 2 :initial-element :ok)
      (concatenate '(simple-string 4) '(#\a) nil "bc" #(#\d))
      (coerce '(1 0 0) '(vector bit 3))
      (coerce #*101 'list)
      (coerce "ab" '(simple-array t (2)))
      (map '(simple-bit-vector 2) #'identity #(1 0))
      (make-sequence 'null 0)
      (make-sequence '(cons symbol list) 2 :initial-element :s)
      (concatenate 'cons "a" nil))`),
  ['(:OK :OK)', '"abcd"', '#*100', '(1 0 1)', '#(#\\a #\\b)', '#*10', 'NIL', '(:S :S)', '(#\\a)']);
  for (const source of [
    "(map '(vector bit 3) #'identity '(1 0))",
    "(make-sequence 'cons 0)", "(make-sequence 'null 1)",
    "(concatenate '(array * (1 1)) '(1))",
    "(coerce #(1) '(vector t 0))", "(merge '(simple-vector 4) #(0) #(1) #'<)",
    "(fill (copy-seq #*011) 2)", "(map 'string #'identity #(1))",
  ]) assert.deepEqual(run('(handler-case ' + source + ' (type-error () :rejected))'), [':REJECTED'], source);
});

test('mapping and quantification use shortest length, primary values and early exits', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((seen nil))
    (values (map nil (lambda (x) (push x seen)) '(a b c)) seen
      (map 'list (lambda (a b) (values (+ a b) :ignore)) #(1 2 3) '(9 8))
      (map 'vector (lambda (x) (declare (ignore x)) (values)) '(a b))
      (some (lambda (x) (if (oddp x) (values (list x) :more) nil)) '(2 3 a))
      (every #'< '(1 2 3) #(2 3))
      (notevery #'oddp #(1 2 a))
      (notany #'evenp nil)))`),
  ['NIL', '(C B A)', '(10 10)', '#(NIL NIL)', '(3)', 'T', 'T', 'T']);
  assert.deepEqual(run(`(let ((n 0) (v (make-array 4 :initial-element 5 :fill-pointer 0)))
    (values (eq v (map-into v (lambda () (incf n)))) (copy-seq v)
            (eq v (map-into v #'+ v '(10 20))) (fill-pointer v) v (aref v 2)))`),
  ['T', '#(1 2 3 4)', 'T', '2', '#(11 22)', '3']);
});

test('REDUCE preserves association, projection order, fresh accumulators and NIL seeds', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(let ((log nil))
    (values (reduce (lambda (a b) (push (list a b) log) (- a b)) #(1 2 3)
                    :from-end t :key (lambda (x) (push x log) x) :initial-value 4)
            log (reduce #'list '(1 2 3) :key #'list)
            (reduce #'list '(1 2 3) :key #'list :from-end t :initial-value nil)
            (reduce #'list '(1 2) :start 1 :end 1)
            (reduce #'+ nil :initial-value nil)
            (reduce #'+ '(6) :key #'1+)))`),
  ['-2', '((1 3) 1 (2 -1) 2 (3 4) 3)', '(((1) (2)) (3))', '((1) ((2) ((3) NIL)))', 'NIL', 'NIL', '7']);
});
