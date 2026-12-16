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

test('result planning uses fixed dimensions and element restrictions across a normalized type', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(deftype sizes () '(or (vector t 10) (vector t 5)))
    (let* ((calls 0)
           (out (map 'sizes (lambda (v) (incf calls) (list v)) '(1 2 3 4 5))))
      (values out calls (typep out 'sizes)
        (map '(or (vector t 5) (vector t 10)) #'identity #(1 2 3 4 5))
        (handler-case (map 'sizes #'identity '(1 2 3 4 5 6))
          (type-error (c) (not (typep (type-error-datum c) (type-error-expected-type c)))))))`),
    ['#((1) (2) (3) (4) (5))','5','T','#(1 2 3 4 5)','T']);
  assert.deepEqual(run(`(values
    (make-sequence '(and (vector bit) (simple-array * (3))) 3 :initial-element 1)
    (concatenate '(or (string 2) (simple-string 4)) "a" "b")
    (merge '(or (simple-bit-vector 1) (simple-bit-vector 3)) '(0 1) '(0) #'<)
    (coerce '(255 10) '(or (vector (mod 256) 2) (vector (unsigned-byte 8) 3)))
    (map '(or null (cons integer list)) #'identity '(1 2))
    (map '(or null (cons integer list)) #'identity nil))`),
    ['#*111','"ab"','#*001','#(255 10)','(1 2)','NIL']);
});

test('compound sequence requests choose storage before calling the mapper', () => {
  const run = fixture();
  assert.deepEqual(run(`(let ((calls 0))
    (values
      (handler-case
        (map '(or (vector bit 1) (vector character 1))
             (lambda (x) (incf calls) x) '(0))
        (type-error () :ambiguous))
      calls
      (handler-case (map '(or null (cons integer list)) #'identity '(a))
        (type-error () :bad-car))
      (array-element-type
        (make-sequence '(or (vector * 2) (vector * 3)) 3))))`),
    [':AMBIGUOUS','0',':BAD-CAR','T']);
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

test('all item and predicate variants agree on directional filtering and preserve nonselected positions', () => {
  const run = fixture();
  for (const [suffix, test] of [['', '3'], ['-if', '#\'oddp'], ['-if-not', '#\'evenp']]) {
    const op = (name: string, options = '') => '(' + name + suffix + ' ' +
      (name.endsWith('substitute') ? '99 ' : '') + test +
      ' (list 3 3 2 3 4 3) :start 1 :end 5 :from-end t ' + options + ')';
    const edits = ['remove', 'delete', 'substitute', 'nsubstitute'].map(name => op(name, ':count 1'));
    const packet = [op('count'), op('find'), op('position'), ...edits].join(' ');
    assert.deepEqual(run('(values ' + packet + ')'),
      ['2', '3', '3', '(3 3 2 4 3)', '(3 3 2 4 3)', '(3 3 2 99 4 3)', '(3 3 2 99 4 3)'], packet);
  }
  assert.deepEqual(run(`(let ((log nil))
    (values (find 2 #((5 a) (3 b) (2 c) (1 d)) :from-end t
              :test #'< :key (lambda (x) (push x log) (car x)))
            log (position 2 '(2 2 3) :test-not #'=)
            (count 1 #(1 1.0 1 1.0))
            (count 1 #(1 1.0 1 1.0) :test #'=)
            (remove 1 #(1 2 3) :count -1)
            (remove 1 #(1 1 1) :count 1 :count 2)
            (substitute :ok 1 #(1 1 1) :count nil)))`),
  ['(3 B)', '((3 B) (2 C) (1 D))', '2', '2', '4', '#(1 2 3)', '#(1 1)', '#(:OK :OK :OK)']);
});

test('SEARCH, MISMATCH and duplicate comparisons root projected keys across a second allocation', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(values
    (search '(x a b y) #(a b 8 a b) :start1 1 :end1 3 :start2 1 :key #'list :test #'equal)
    (search '(a a) #(a a a) :from-end t :key #'list :test #'equal)
    (search nil '(a b c) :start2 1 :end2 2 :from-end t)
    (search nil '(a b c) :start2 1 :end2 2)
    (search '(a b) '(a))
    (mismatch '(z 1 2 3) #(2 3) :start1 1 :from-end t)
    (mismatch '(z 1 2 3) #(1 2) :start1 1)
    (mismatch '(z 1 2 3) #(y 9 2 3) :start1 1 :start2 1 :from-end t :key #'list :test #'equal)
    (mismatch #(2 3) '(1 2 3) :from-end t)
    (mismatch #(1 2 3) '(1 2 3) :test-not #'/=)
    (remove-duplicates '(1 2 1 3 2) :key #'list :test #'equal)
    (remove-duplicates "AaBbCa" :test #'char-equal :from-end t :start 1))`),
  ['3', '1', '2', '1', 'NIL', '2', '3', '2', '0', 'NIL', '(1 3 2)', '"AaBC"']);
});

test('destructive operators retain specialization and update only the selected active range', () => {
  const run = fixture();
  assert.deepEqual(run(`(let* ((v (make-array 6 :initial-contents '(1 0 1 1 0 1) :fill-pointer 5 :element-type 'bit))
                            (x (list 9 1 2 1 9)))
    (values (remove 1 v) (copy-seq v)
            (eq v (delete 1 v :start 1 :from-end t :count 1)) (copy-seq v)
            (eq v (nsubstitute 0 1 v :count 1)) (copy-seq v)
            (eq v (delete-duplicates v :from-end t))
            (fill-pointer v) v (aref v 5) (bit-vector-p v)
            (eq x (delete-duplicates x :start 1 :end 4)) x
            (delete 0 (copy-seq #*0101))))`),
  ['#*00', '#*10110', 'T', '#*1010', 'T', '#*0010', 'T', '2', '#*01', '1', 'T', 'T', '(9 2 1 9)', '#*11']);
  assert.deepEqual(run(String.raw`(let* ((base (copy-seq "zAbcZ"))
      (v (make-array 3 :displaced-to base :displaced-index-offset 1 :element-type 'character)))
    (values (substitute #\i #\a v :test #'char-equal) (copy-seq base)
            (eq v (nsubstitute-if-not #\i #'upper-case-p v)) base))`),
  ['"ibc"', '"zAbcZ"', 'T', '"zAiiZ"']);
});

test('MERGE and bottom-up stable sorting retain ties and handle uneven tails, empty runs and active vectors', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(let ((x (make-array 6 :initial-contents '(3 5 1 4 2 0) :fill-pointer 5)))
    (values (eq x (sort x #'<)) x (aref x 5)
      (stable-sort (list '(2 a) '(1 b) '(2 c) '(1 d) '(1 e))
        (lambda (x y) (< (car x) (car y))) :key (lambda (pair) (list (car pair))))
      (merge 'vector (list '(1 x) '(3 y)) (list '(1 a) '(1 b) '(2 c)) #'< :key #'car)
      (merge 'string "abd" "bce" #'char<)
      (merge 'bit-vector nil #*01 #'<)
      (sort nil #'>)))`),
  ['T', '#(1 2 3 4 5)', '0', '((1 B) (1 D) (1 E) (2 A) (2 C))',
    '#((1 X) (1 A) (1 B) (2 C) (3 Y))', '"abbcde"', '#*01', 'NIL']);
});

test('sequence callbacks run inside the caller dynamic extent and unwind through nested Machine.call', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(defparameter *bias* 1)
    (let ((clean nil))
      (values (catch 'done
                (let ((*bias* 9))
                  (unwind-protect
                    (map 'list (lambda (x) (if (oddp x) (throw 'done (list *bias* x)) (list x))) #(2 3 4))
                    (setq clean (list *bias*)))))
              clean *bias*
              (block stop (reduce (lambda (x y) (return-from stop (list x y))) '(1 2 3) :key #'list))
              (catch 'done (sort (list 2 1) (lambda (x y) (throw 'done (+ x y)))))
              (handler-case (find-if (lambda (x) (error "bad item ~S" x)) '(1))
                (error () :handled))
              (map 'list #'list #(1 2))))`),
  ['(9 3)', '(9)', '1', '((1) (2))', '3', ':HANDLED', '((1) (2))']);
});

test('adjustment in a callback keeps displaced vector accesses on the current backing store', () => {
  const run = fixture(true);
  // Exercise the internal storage-lifetime contract under reentrant adjustment.
  // Programs that structurally modify a sequence while traversing it are not
  // portable, so this case is deliberately separate from the SBCL comparison.
  assert.deepEqual(run(`(let* ((owner (make-array 4 :adjustable t :initial-contents '(9 1 2 3)))
                             (view (make-array 3 :displaced-to owner :displaced-index-offset 1)))
    (map 'list (lambda (x)
        (when (= x 1) (adjust-array owner 5 :initial-contents '(0 5 6 7 8))) (list x))
      view))`), ['((1) (6) (7))']);
});

test('a compiled unit relocates keyword arguments, callbacks, projections and SETF writers into a fresh world', () => {
  const compiler = new Session();
  const file = compiler.compile(`(defun edit (x)
      (setf (subseq x 0 2) (reverse x))
      (setf (elt x 2) 7)
      (map 'list (lambda (k) (list k k))
        (remove-if #'oddp x :count 1 :from-end t :key #'1+)))
    (edit (vector 1 2 3 4))`, 'sequence-unit.lisp');
  compiler.close();
  const session = new Session(new World(new Heap({ stress: true, verify: true })));
  const output = printer(session.world);
  try {
    assert.deepEqual(session.load(file).map(x => output.print(x)), ['((4 4) (3 3) (7 7))']);
  } finally { session.close(); }
});

test('MERGE tries the first sequence key first and retains both fresh keys across a second predicate call', () => {
  const run = fixture(true);
  // The first comparison allocates without retaining the projected keys.
  // No reverse call is needed if the left key is already strictly less.
  assert.deepEqual(run(`(let ((events nil))
    (flet ((less (a b)
             (push (list (car a) (car b)) events)
             (< (car a) (car b))))
      (values (merge 'list (list 1) (list 2) #'less :key #'list)
              (merge 'list (list 3) (list 2) #'less :key #'list)
              (merge 'list (list 4) (list 4) #'less :key #'list)
              (reverse events))))`),
  ['(1 2)', '(2 3)', '(4 4)', '((1 2) (3 2) (2 3) (4 4) (4 4))']);
});

test('a transfer during a callback publishes no new active length and leaves the machine usable', () => {
  const run = fixture(true);
  // This tests the VM publication policy. Intermediate element contents
  // after an exceptional exit are not compared to a portable reference.
  assert.deepEqual(run(`(let ((v (make-array 5 :fill-pointer 2 :initial-element 9)))
    (values
      (catch 'done
        (map-into v (lambda (x) (if (= x 4) (throw 'done (list x)) x)) '(1 2 3 4 5)))
      (length v) (array-dimension v 0)
      (catch 'done
        (delete-if (lambda (x) (if (= x 2) (throw 'done (list x)) t)) v))
      (fill-pointer v)
      (map-into v #'+ '(1 2 3) '(10 20 30))
      (length v)))`),
  ['(4)', '2', '5', '(2)', '2', '#(11 22 33)', '3']);
});

test('nested callbacks preserve pairwise projections across further Lisp execution and collection', () => {
  const run = fixture(true);
  assert.deepEqual(run(`(flet ((project (x) (map 'list #'list (list x x)))
                              (check (x y) (every #'equal (copy-seq x) (copy-seq y))))
    (values (search '(1 2) #(1 2 3 1 2) :from-end t :key #'project :test #'check)
            (mismatch '(1 2 3) #(1 4 3) :from-end t :key #'project :test #'check)
            (remove-duplicates '(1 2 3 1) :from-end t :key #'project :test #'check)))`),
  ['3', '2', '(1 2 3)']);
});
