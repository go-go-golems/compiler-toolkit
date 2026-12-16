import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, printer, restore, Session, World } from '../src/index.ts';

function stress() { return new Session(new World(new Heap({ stress: true, verify: true }))); }
function sample(session: Session, source: string) {
  const values = session.evaluate(source, 'format.lisp');
  session.world.heap.collect();
  return values.map(x => printer(session.world).print(x));
}

test('nested FORMAT controls preserve the right argument cursor and escape destination', () => {
  const s = stress();
  try {
    const forms = [
      [`(format nil "~{~A~^, ~}" '(alpha beta gamma))`, 'ALPHA, BETA, GAMMA'],
      [`(format nil "~:{~A~^/~A~:^;~}" '((1 2) (3) (4 5)))`, '1/2;34/5'],
      [`(format nil "~{~#[none~;~A~:;~A~^ ~]~:}" nil)`, 'none'],
      [`(format nil "~3{+~} ~0{never~:}" '(1) nil)`, '+++ '],
      [`(format nil "~1{~:}" "constant" nil)`, 'constant'],
      [`(format nil "~?/~@?/~A" "~A~^failed" '(1) "~A ~A" 2 3 4)`, '1/2 3/4'],
      [`(format nil "~@{~V,#^~A~}" 0 1 1 2)`, '1'],
      [`(format nil "~A:~1,#,3^X~A" 1 2)`, '1:'],
      [`(format nil "~(~A~^!~)?" 'abc)`, 'abc'],
      // CLHS 22.3.8.1 uses STRING-CAPITALIZE and corresponding character
      // case pairs. CTK classifies é, è and ß as uncased.
      [`(format nil "~:(~A foo-bar~) ~@(word~) ~:@(ß~)" "élève")`, 'éLèVe Foo-Bar Word ß'],
      [`(format nil "~8,3,1,'🌍@A" "🐾X")`, '🌍🌍🌍🌍🌍🌍🌍🐾X'],
      [`(format nil "x~
  y~:
  z~@
  !")`, 'xy  z\n!'],
      [`(format nil "~10<aa~;bb~;~^cc~>")`, 'aa      bb'],
      [`(format nil "zzz~6<~%~0,7:;a~;b~>")`, 'zzz\na    b'],
    ];
    for (const [src, expected] of forms) {
      const [value] = s.evaluate(src);
      assert.equal(s.world.heap.text(value), expected, src);
    }
    assert.deepEqual(sample(s, `(values (handler-case (format nil "~{x~}" '(1)) (program-error () :no-progress))
      (handler-case (format nil "~{~]") (program-error () :unmatched)))`), [':NO-PROGRESS', ':UNMATCHED']);
  } finally { s.close(); }
});

test('FORMATTER survives a fresh load and nested callback effects execute once on the selected stream', () => {
  const s = new Session();
  const file = s.compile(`
    (defparameter *calls* nil)
    (defparameter *f* (formatter "~A/~D"))
    (defun inspect-mark (stream value colon at &rest args)
      (push (list (eq stream *standard-output*) colon at args) *calls*)
      (format stream "~A" value))
    (defun exercise ()
      (let* ((s (make-string-output-stream)) (*standard-output* s)
             (unused (funcall *f* s 'word 5 'rest)))
        (format t ":~8<~V,#,'X:@/inspect-mark/~;~A~>:" 17 'left 'a)
        (format s "~@?" *f* 'right 7)
        (values (get-output-stream-string s) unused *calls*)))`);
  s.close();
  const target = stress();
  try {
    target.load(file);
    target.world.heap.collect();
    assert.deepEqual(sample(target, '(exercise)'), ['"WORD/5:LEFT   A:RIGHT/7"', '(REST)', '((T T T (17 2 #\\X)))']);
    assert.deepEqual(sample(target, `(let ((s (make-string-output-stream)))
      (catch 'done (format s (lambda (stream) (princ 'before stream) (throw 'done 7))))
      (format s "/~A" :after) (get-output-stream-string s))`), ['"BEFORE/AFTER"']);
    assert.deepEqual(sample(target, `(let ((buffer (make-array 1 :element-type 'character :adjustable t :fill-pointer 0)))
      (values (format buffer "~A~A" "α" "🐾") buffer (fill-pointer buffer)))`), ['NIL', '"α🐾"', '2']);
  } finally { target.close(); }
});

test('WRITE obeys temporary overrides, printer bounds, graph labels and readable restrictions', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, `(let ((*print-case* :downcase) (*print-base* 16))
      (values (write-to-string '(abc 17 1/2) :radix t :case :upcase)
        (write-to-string '(xyz 17))
        (write-to-string '((a b c) d e f) :length 2 :level 1)
        (write-to-string #2A((1 2) (3 4)) :length 1)
        (write-to-string (make-symbol "OK") :gensym nil)
        (write-to-string '#1=(x . #1#) :circle t)))`),
    ['"(|ABC| #x11 #x1/2)"', '"(xyz 11)"', '"(# |D| ...)"', '"#2A((1 ...) ...)"', '"ok"', '"#1=(x . #1#)"']);
    assert.deepEqual(sample(s, `(let* ((x (list 3 4)) (v (list x x)))
      (values (write-to-string v :circle nil) (write-to-string v :circle t)
        (write-to-string v :readably t :escape nil :length 0)
        (handler-case (write-to-string #'list :readably t)
          (print-not-readable (e) (eq #'list (print-not-readable-object e))))))`),
    ['"((3 4) (3 4))"', '"(#1=(3 4) #1#)"', '"(#1=(3 4) #1#)"', 'T']);
    assert.deepEqual(sample(s, `(let ((*print-base* 2))
      (values (with-standard-io-syntax (write-to-string 17)) (write-to-string 17)))`), ['"17"', '"10001"']);
  } finally { s.close(); }
});

test('logical blocks lay out buffered actions once, observing the margin and dynamic print limits', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, `(let ((*print-pretty* t) (*print-right-margin* 8) (n 0) (s (make-string-output-stream)))
      (pprint-logical-block (s '(aa bb cc) :prefix "(" :suffix ")")
        (tagbody again (pprint-exit-if-list-exhausted)
          (incf n) (princ (pprint-pop) s) (pprint-exit-if-list-exhausted)
          (write-string " " s) (pprint-newline :fill s) (go again)))
      (values (get-output-stream-string s) n
        (format nil "~:<~@{~A~^ ~_~}~:>" '(aa bb cc))
        (format nil "~<|~@;~A ~:@_~A~;!~:>" '(aa bb))
        (format nil "~:<~A ~2I~:@_~A~:>" '(aa bb))
        (let ((*print-length* 2)) (format nil "~:<~@{~A~^ ~:_~}~:>" '(aa bb cc)))))`),
    ['"(AA BB\n CC)"', '3', '"(AA\n BB\n CC)"', '"|AA\n|BB!"', '"(AA\n   BB)"', '"(AA BB\n ...)"']);
  } finally { s.close(); }
});

test('pprint dispatch copies keep captured closures live and honor priority and deletion', () => {
  const s = stress();
  try {
    s.evaluate(`(defparameter *custom* (copy-pprint-dispatch nil))
      (defparameter *hits* 0)
      (set-pprint-dispatch 'integer (lambda (s x) (princ "INT" s)) 1 *custom*)
      (let ((tag (list "BIT")))
        (set-pprint-dispatch 'bit (lambda (s x) (incf *hits*) (princ (car tag) s)) 2 *custom*))
      (defparameter *snapshot* (copy-pprint-dispatch *custom*))
      (set-pprint-dispatch 'bit nil 0 *custom*)`);
    s.world.heap.collect();
    assert.deepEqual(sample(s, `(let ((*print-pretty* t) (*print-pprint-dispatch* *snapshot*))
      (values (write-to-string '(1 3)) (write-to-string 0 :pprint-dispatch *custom*)
        (nth-value 1 (pprint-dispatch 1)) *hits*))`), ['"(BIT INT)"', '"INT"', 'T', '1']);
  } finally { s.close(); }
});

test('graph labels span custom printers, fallback PRINT-OBJECT and PPRINT-POP across collection', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, `(let ((*print-circle* t))
       (values (with-output-to-string (s) (pprint-fill s '#1=(x . #1#)))
         (format nil "~:<~@{~W~^ ~}~:>" '#2=(abc . #2#))
         (format nil "~:<~@{~W~^ ~}~:>" '(left . right))
         (with-output-to-string (s) (pprint-linear s '(#3=(a b) #3#)))))`),
    ['"#1=(X . #1#)"', '"#1=(ABC . #1#)"', '"(LEFT . RIGHT)"', '"(#1=(A B) #1#)"']);
    s.evaluate(`
      (defparameter *custom* (copy-pprint-dispatch nil))
      (defparameter *seen* nil)
      (let ((wrapper (list "tag")))
        (set-pprint-dispatch '(cons (eql annotation) *)
          (lambda (stream obj)
            (push (car obj) *seen*)
            (pprint-logical-block (stream obj :prefix "[" :suffix "]")
              (pprint-pop)
              (format stream "~A ~A" (car wrapper) (princ-to-string (pprint-pop)))
              (fresh-line stream)
              (princ (pprint-pop) stream))) 1 *custom*))
      (set-pprint-dispatch '(cons (eql fallback) *)
        (lambda (stream obj) (print-object obj stream)) 1 *custom*)`);
    s.world.heap.collect();
    assert.deepEqual(sample(s, `(let ((*print-circle* t) (*print-pretty* t) (*print-pprint-dispatch* *custom*))
      (let ((a (list 'annotation 33 'ok)) (b (list 'fallback 19)))
        (values (write-to-string (list a a)) (write-to-string (list b b)) *seen*)))`),
    ['"(#1=[tag 33\nOK]\n #1#)"', '"(#1=(FALLBACK 19) #1#)"', '(ANNOTATION)']);
    assert.deepEqual(sample(s, `(let ((*print-pretty* t) (*print-pprint-dispatch* (copy-pprint-dispatch nil)))
      (set-pprint-dispatch 'integer (lambda (s n) (throw 'escaped (list n))))
      (with-output-to-string (out)
        (catch 'escaped (write 33 :stream out))
        (write 44 :stream out :pretty nil)))`), ['"44"']);
  } finally { s.close(); }
});

test('conditional breaks, character readback and explicit unreadability', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, String.raw`(let ((*print-pretty* t))
      (values (char-code (read-from-string (format nil "~S" #\🌍)))
        (with-output-to-string (s)
          (print-unreadable-object (11 s :type t) (write-string "value" s)))
        (with-output-to-string (s)
          (pprint-logical-block (s nil :prefix "[" :suffix "]")
            (princ 'ab s)
            (pprint-tab :line 5 1 s)
            (princ 'cd s)))
        (let ((*print-right-margin* 7) (*print-miser-width* 8))
          (format nil "~:<~A ~@_~A~:>" '(abc xyz)))
        (let ((*print-lines* 1) (*print-right-margin* 7))
          (format nil "~:<~A ~_~A~:>" '(abc xyz)))
        (handler-case (let ((*print-readably* t)) (print-unreadable-object ('oops nil)))
          (print-not-readable (e) (print-not-readable-object e)))))`),
    ['127757', '"#<FIXNUM value>"', '"[AB  CD]"', '"(ABC\n XYZ)"', '"(ABC ..)"', 'OOPS']);
  } finally { s.close(); }
});

test('PPRINT-POP counts requests even when NIL supplies all popped values', () => {
  const s = stress();
  try {
    for (const [limit, output] of ['{...}', '{1 ...}', '{1 2 ...}', '{1 2 3}'].entries()) {
      const [value] = s.evaluate(`(let ((*print-length* ${limit}))
        (with-output-to-string (s)
          (pprint-logical-block (s nil :prefix "{" :suffix "}")
            (pprint-pop) (write-string "1 " s)
            (pprint-pop) (write-string "2 " s)
            (pprint-pop) (write-string "3" s))))`);
      assert.equal(s.world.heap.text(value), output);
    }
    assert.deepEqual(sample(s, `(let ((*print-length* 2))
      (with-output-to-string (s) (pprint-linear s '(a b))))`), ['"(A B)"']);
  } finally { s.close(); }
});

test('PRINC changes only letters affected by readtable case and recognizes digits inside words', () => {
  const s = stress();
  try {
    for (const [mode, string] of [
      ['upcase', 'Xyz xyz xyz X1z-Xz x z'],
      ['downcase', 'XYZ Xyz XYZ X1Z-XZ X Z'],
      ['preserve', 'XYZ xyz xYZ X1Z-XZ x z'],
      ['invert', 'XYZ xyz xYZ X1Z-XZ x z'],
    ]) {
      const [word] = s.evaluate(`(let ((*print-case* :capitalize) (*readtable* (copy-readtable nil)))
        (setf (readtable-case *readtable*) :${mode})
        (princ-to-string (make-symbol "XYZ xyz xYZ X1Z-XZ x z")))`);
      assert.equal(s.world.heap.text(word), string, mode);
    }
    assert.deepEqual(sample(s, String.raw`(with-standard-io-syntax
      (let ((*readtable* (copy-readtable nil)))
        (make-dispatch-macro-character #\! t)
        (values (prin1-to-string (read-from-string "123!"))
          (prin1-to-string (make-symbol "123JSON"))
          (prin1-to-string (make-symbol "3E+4"))
          (prin1-to-string (make-symbol "1/2"))
          (prin1-to-string (make-symbol "...")))))`),
    ['"123!"', '"#:123JSON"', '"#:|3E+4|"', '"#:|1/2|"', '"#:|...|"']);
    const [space] = s.evaluate(String.raw`(format nil "~S ~@C ~:C" #\Space #\Space #\Space)`);
    assert.equal(s.world.heap.text(space), '#\\  #\\  Space');
  } finally { s.close(); }
});

test('printing a huge empty array bounds repeated prefixes by both level and length', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, `(let ((a (make-array (list (1- array-dimension-limit) 0))))
      (values (write-to-string a :length 2) (write-to-string a :length 2 :level 1)
        (write-to-string a :level 0)))`), ['"#2A(() () ...)"', '"#2A(# # ...)"', '"#"']);
  } finally { s.close(); }
});

test('nested FORMAT fields finish their own layout and observe the logical prefix column', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, `(let ((*print-pretty* t))
      (values (format nil "~:<~(~A~)~:>" '((HELLO WORLD)))
        (format nil "~:<~10<~A~;~A~>~:>" '((A B) C))
        (format nil "~:<~4T~A~:>" '(U))
        (format nil "~:<~&~A~:>~&X" '(U))))`),
    ['"((hello world))"', '"((A B)    C)"', '"(   U)"', '"(\nU)\nX"']);
    for (const length of [71, 72]) {
      const prefix = 'P'.repeat(length);
      const [value] = s.evaluate(`(format nil "~A~<~%~:;x~>" "${prefix}")`);
      assert.equal(s.world.heap.text(value), prefix + (length === 72 ? '\nx' : 'x'));
    }
  } finally { s.close(); }
});

test('every non-graphic scalar has a readable name and ~:C uses it', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, String.raw`(values
      (loop for i in '(0 8 9 10 12 13 31 127 128 159 8203 8232 65535 1114111)
            for c = (code-char i) for n = (char-name c)
            always (and (not (graphic-char-p c))
                        (string= n (format nil "~:C" c))
                        (char= c (name-char (string-downcase n)))
                        (char= c (read-from-string (format nil "~@C" c)))))
      (char-code #\u+0000) (name-char "U+D800") (name-char "U+110000")
      (graphic-char-p #\🦉) (standard-char-p #\🦉) (format nil "~:C" #\🦉)
      (format nil "~v,,2A|~v,,2S" -1 :x -2 'abc))`),
      ['T', '0', 'NIL', 'NIL', 'T', 'NIL', '"🦉"', '"X  |ABC  "']);
  } finally { s.close(); }
});

test('shared list tails contribute labels only when visible within the length limit', () => {
  const s = stress();
  try {
    assert.deepEqual(sample(s, `(let* ((*print-pretty* t) (*print-circle* t)
        (end (list 8)) (shared (list* end 7 end)) (cycle (list 2)) (prefix (cons 1 cycle)))
      (setf (cdr cycle) cycle)
      (flet ((render (x n)
               (let ((*print-length* n))
                 (with-output-to-string (stream)
                   (pprint-logical-block (stream x :prefix "{" :suffix "}")
                     (loop for first = t then nil do
                       (pprint-exit-if-list-exhausted)
                       (unless first (write-char #\\Space stream))
                       (write (pprint-pop) :stream stream)))))))
        (values (render shared 1) (render shared 2) (render shared 3)
                (render prefix 1) (render prefix 2) (render prefix 3)
                (render '(1 . 2) 1) (write-to-string shared :length 2))))`),
      ['"{(8) ...}"', '"{(8) 7 ...}"', '"{#1=(8) 7 . #1#}"',
       '"{1 ...}"', '"{1 2 ...}"', '"{1 . #1=(2 . #1#)}"', '"{1 . 2}"', '"((8) 7 ...)"']);
    // Printing a nested object can increase its visible length, even all
    // the way to NIL. Use a finite limit to keep a missed cycle bounded.
    assert.deepEqual(sample(s, `(let* ((*print-length* 1) (*print-circle* t)
          (tail (list 3)) (x (list* 1 2 tail)))
        (setf (cdr tail) tail)
        (with-output-to-string (stream)
          (pprint-logical-block (stream (list x))
            (write (pprint-pop) :stream stream :length 4))))`),
      ['"(1 2 . #1=(3 . #1#))"']);
    // A shared tail that starts a new list can expose hidden children.
    assert.deepEqual(sample(s, `(let* ((x (list 4)) (tail (list 2 (list x x))))
        (write-to-string (list (cons 1 tail) tail) :length 2 :circle t))`),
      ['"((1 . #1=(2 (#2=(4) #2#))) #1#)"']);
  } finally { s.close(); }
});

test('default structure syntax keeps keyword markers when printing aesthetic slot values', () => {
  const s = stress();
  try {
    s.evaluate('(defstruct example text color)');
    assert.deepEqual(sample(s, `(let ((x (make-example :text "abc" :color :green)))
      (values (write-to-string x :length 0 :escape nil)
              (write-to-string x :length 1 :escape nil)
              (princ-to-string x)))`),
      ['"#S(EXAMPLE ...)"', '"#S(EXAMPLE :TEXT abc ...)"', '"#S(EXAMPLE :TEXT abc :COLOR GREEN)"']);
  } finally { s.close(); }
});

test('FORMAT and FORMATTER consume NIL radix arguments and normalize negative padding minima', t => {
  const s = new Session();
  t.after(() => s.close());
  const controls = [
    ['~vR/~v:R/~v@R', 'nil 5 nil 7 nil 9', 'five/seventh/IX'],
    ['~10,-1R/~-1D/~vB/~vO/~vX', '123 123 huge 9 huge 9 huge 9', '123/123/1001/11/9'],
    ['~-100000000000000000000A/~4,,vA/~vS', '"xyz" -1 "abcd" huge 123', 'xyz/abcd/123'],
    ['~5,2,vA/~v,2,1A', '-1 "x" huge "z"', 'x    /z '],
  ];
  for (const [control, args, expected] of controls) {
    const values = s.evaluate(`(let ((huge (- (ash 1 100))))
      (values (format nil "${control}" ${args})
              (format nil (formatter "${control}") ${args})))`);
    assert.deepEqual(values.map(x => s.world.heap.text(x)), [expected, expected], control);
  }
});

test('implicit fill follows loop and conditional clauses through live margins and per-line prefixes', t => {
  const s = new Session();
  t.after(() => s.close());
  const controls = [
    ['~:@<~@{~A~^ ~}~:@>', '1 2 3', 2, '(1\n 2\n 3)'],
    ['~:@<~@{~A~^ ~}~:@>', '1 2 3', 10, '(1 2 3)'],
    ['~@<**~@;~@{~A~^       ~}~;XX~:@>', '1 2 3', 3, '**1\n**2\n**3XX'],
    ['~@<~[x   y~;z~]~:@>', '0', 2, 'x\ny'],
    ['~<~v:/pprint-tabular/~:>', "'(nil (m m))", 100, '(M               M)'],
    ['~<~v:/pprint-tabular/~:>', "'(4 (m m))", 100, '(M   M)'],
    ['~4,,3<~A~>', '"longer"', 100, 'longer'],
    ['~4,,3<~A~>', '"abc"', 100, ' abc'],
    ['~4,,3<~A~;~A~>', '"xx" "yy"', 100, 'xx   yy'],
  ] as const;
  for (const [control, args, margin, expected] of controls) {
    const values = s.evaluate(`
      (let ((*print-pretty* t) (*print-right-margin* ${margin}) (*print-readably* nil))
        (values (format nil "${control}" ${args})
                (format nil (formatter "${control}") ${args})))`);
    assert.deepEqual(values.map(x => s.world.heap.text(x)), [expected, expected], control);
  }
});

test('restored fill plans consult the live table and margin and execute user printers once per item', t => {
  const writer = new Session();
  const bytes = (() => {
    try {
      writer.evaluate(`
        (defparameter *marks* 0)
        (defparameter *table* (copy-pprint-dispatch nil))
        (set-pprint-dispatch '(eql :tick)
          (lambda (s obj) (declare (ignore obj)) (incf *marks*) (write-char #\\x s))
          1/3 *table*)
        (defparameter *layout* (formatter "~:@<~@{~W~^ ~}~:@>"))`);
      return writer.image().save();
    } finally { writer.close(); }
  })();
  const s = restore(bytes);
  t.after(() => s.close());
  s.world.heap.collect();
  assert.deepEqual(sample(s, `
    (let ((*print-pretty* t) (*print-readably* nil))
      (flet ((render (margin)
               (let ((*print-right-margin* margin) (*print-pprint-dispatch* *table*))
                 (format nil *layout* :tick :tick))))
        (values (render 10) *marks* (render 2) *marks*
                (handler-case (copy-pprint-dispatch :wrong)
                  (type-error (c) (typep *table* (type-error-expected-type c))))
                (write-to-string :tick))))`),
    ['"(x x)"', '2', '"(x\n x)"', '4', 'T', '":TICK"']);
  s.world.heap.verify();
});
