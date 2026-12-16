import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, Session, World, printer } from '../src/index.ts';
import { primitives } from '../src/world/primitives.ts';

function fixture() {
  const heap = new Heap({ stress: true, verify: true });
  const session = new Session(new World(heap));
  const output = printer(session.world);
  return (source: string) => session.evaluate(source, 'text.lisp').map(x => output.print(x));
}

test('character and string relations agree across equal, earlier and later scalar pairs', () => {
  const w = new World(new Heap({ stress: true, verify: true })), h = w.heap, functions = primitives(w);
  // Expected truth values for (A,B), (A,A), (B,A). STRING ordering and
  // inequality return the first mismatch index instead of a boolean.
  const cases: [string, string, boolean[]][] = [
    ['=', '-EQUAL', [false, true, false]], ['/=', '-NOT-EQUAL', [true, false, true]],
    ['<', '-LESSP', [true, false, false]], ['<=', '-NOT-GREATERP', [true, true, false]],
    ['>', '-GREATERP', [false, false, true]], ['>=', '-NOT-LESSP', [false, true, true]],
  ];
  for (const [sensitive, folded, results] of cases) for (const suffix of [sensitive, folded]) {
    const chars = functions.get('CHAR' + suffix)!;
    const strings = functions.get('STRING' + suffix)!;
    const pairs = [['A', 'B'], ['A', 'A'], ['B', 'A']];
    for (const [i, [a, y]] of pairs.entries()) {
      const b = suffix === folded ? y.toLowerCase() : y;
      assert.deepEqual(chars([h.character(a), h.character(b)]), [results[i] ? w.t : w.nil], suffix);
      h.scope(keep => {
        const args = [keep(h.string('🦉p' + a + 'x')), keep(h.string('p' + b)),
          w.keyword('START1'), h.integer(1n), w.keyword('END1'), h.integer(3n)];
        const success = sensitive === '=' ? w.t : h.integer(i === 1 ? 3n : 2n);
        assert.deepEqual(strings(args), [results[i] ? success : w.nil], suffix);
      });
    }
  }
});

test('inequality checks nonadjacent duplicates, and scalar order differs from UTF-16 order', () => {
  const run = fixture();
  assert.deepEqual(run(String.raw`(values (char/= #\a #\b #\a) (char-not-equal #\A #\b #\a)
      (char= #\z) (char/= #\z) (char>= #\b #\b #\a) (char-lessp #\A #\b #\C))`),
    ['NIL', 'NIL', 'T', 'T', 'T', 'T']);
  // The private-use scalar U+E000 follows UTF-16 high surrogates, but precedes U+1F989.
  assert.deepEqual(run('(values (char> #\\🦉 #\\\ue000) (string> "🦉" "\ue000"))'), ['T', '0']);
});

test('bounded comparisons report first-string locations at mismatches and prefix ends', () => {
  const run = fixture();
  assert.deepEqual(run(`(values (string/= "zzabc" "abd" :start1 2)
      (string< "" "a") (string>= "ab" "ab") (string-not-lessp "0AbC3" "xab" :start2 1 :start1 1 :end1 3)
      (string> "xxab" "a" :start1 2) (string-equal :word "Word")
      (string= "zabc" "abc" :start1 1 :start1 2 :end2 nil))`), ['4', '0', '2', '3', '3', 'T', 'T']);
  assert.throws(() => run('(string= "a" "a" :end2 2)'), /index out of bounds/);
  assert.throws(() => run('(string< "abc" nil :start1 2 :end1 1)'), /index out of bounds/);
  assert.throws(() => run('(char "abc" -1)'), /index out of bounds/);
});

test('all supported radices round-trip every digit and reject the first invalid one', () => {
  const w = new World(), h = w.heap, functions = primitives(w);
  const digit = functions.get('DIGIT-CHAR')!, weight = functions.get('DIGIT-CHAR-P')!;
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let base = 2; base <= alphabet.length; base++) {
    const radix = h.integer(BigInt(base));
    for (let i = 0; i < base; i++) {
      const value = h.integer(BigInt(i));
      assert.deepEqual(digit([value, radix]), [h.character(alphabet[i])]);
      assert.deepEqual(weight([h.character(alphabet[i].toLowerCase()), radix]), [value]);
    }
    assert.deepEqual(digit([radix, radix]), [w.nil]);
    assert.deepEqual(weight([h.character(alphabet[base] ?? '@'), radix]), [w.nil]);
  }
  assert.throws(() => digit([h.integer(0n), h.integer(1n)]), /radix/);
});

test('scalar conversions, names, ASCII predicates and literal designators', () => {
  const run = fixture();
  assert.deepEqual(run(String.raw`(values (string #\a) (symbol-name :word) (character :z)
      (name-char "linefeed") (char-name #\Space)
      (char-int #\🦉) (char-code #\🦉) (code-char 129417)
      (code-char 55296) (code-char 1114112) (code-char -1))`),
    ['"a"', '"WORD"', '#\\Z', '#\\Newline', '"Space"', '129417', '129417', '#\\🦉', 'NIL', 'NIL', 'NIL']);
  assert.deepEqual(run(String.raw`(values (characterp 'x) (stringp :a) (simple-string-p "")
      (graphic-char-p #\Tab) (standard-char-p #\Newline) (both-case-p #\z)
      (upper-case-p #\A) (lower-case-p #\b) (alphanumericp #\2) (alpha-char-p #\2)
      (char-upcase #\ß) (char-downcase #\Z))`),
    ['NIL', 'NIL', 'T', 'NIL', 'T', 'T', 'T', 'T', 'T', 'NIL', '#\\ß', '#\\z']);
});

test('bounded case mapping resets word state at the range start and preserves aliases only for destructive forms', () => {
  const run = fixture();
  assert.deepEqual(run(`(values (string-upcase "aBcde" :start 1 :end 4)
      (string-capitalize "abc 3a-BB" :start 1) (string-downcase :HELLO)
      (string-upcase "🦉ßx" :start 2) (string-upcase "xy" :start 1 :end 1))`),
    ['"aBCDe"', '"aBc 3a-Bb"', '"hello"', '"🦉ßX"', '"xy"']);
  assert.deepEqual(run(`(let ((s (copy-seq "AbCd")))
      (values (string-upcase s) (eq s (nstring-downcase s :end 3)) (nstring-upcase s :start 1)
              (eq s (nstring-capitalize s)) s))`), ['"ABCD"', 'T', '"Abcd"', 'T', '"Abcd"']);
});

test('setting CHAR and SCHAR evaluates the string, position and value once in order', () => {
  const run = fixture();
  assert.deepEqual(run(String.raw`(let ((n 0))
    (let ((s (make-string 2 :element-type 'character
              :initial-element (progn (incf n) #\a)
              :initial-element (progn (incf n) #\b))))
      (values (setf (schar (progn (incf n) s) (- n 3)) (progn (incf n) #\🦉))
              (setf (char s 1) #\z) s n)))`), ['#\\🦉', '#\\z', '"🦉z"', '4']);
  assert.deepEqual(run('(values (make-string 0) (length (make-string 2)))'), ['""', '2']);
  for (const n of ['-1', '99999999999999999999999999']) {
    assert.deepEqual(run('(handler-case (make-string ' + n + ') (type-error (c) (type-error-datum c)))'), [n]);
  }
  assert.throws(() => run('(make-string 1 :initial-element 0)'), /expected a character/);
});

test('repeated string allocation charges exactly one header and a word per scalar before filling', () => {
  const h = new Heap({ maxWords: 3, stress: true, verify: true });
  const c = h.character('🦉');
  h.scope(keep => {
    const s = keep(h.makeString(2, c));
    assert.equal(h.text(s), '🦉🦉');
    assert.equal(h.describe().usedWords, 3);
    assert.throws(() => h.makeString(0, c), /heap word limit/);
    assert.equal(h.text(s), '🦉🦉');
  });
  assert.throws(() => h.makeString(0x1ffffffd, c), /heap word limit/);
  assert.equal(h.text(h.makeString(0, c)), '');
  h.verify();
});

test('character designators and argument domains signal through Lisp handlers', t => {
  const s = new Session(new World(new Heap({ stress: true, verify: true })));
  t.after(() => s.close());
  const show = printer(s.world);
  const run = (source: string) => s.evaluate(source).map(x => show.print(x));
  assert.deepEqual(run(String.raw`(values (char-code (character "🦉"))
    (char-code (character (make-symbol "🦉")))
    (char-code (character (make-array 3 :element-type 'character :initial-element #\x :fill-pointer 1))))`),
    ['129417', '129417', '120']);
  for (const [input, datum] of [
    ['(character :many)', ':MANY'], ['(character "")', '""'], ['(character "ab")', '"ab"'],
    ['(char-upcase 8)', '8'], ['(char-code "x")', '"x"'], ['(code-char :bad)', ':BAD'],
    ['(digit-char-p #\\X 37)', '37'], ['(digit-char :no)', ':NO'], ['(char= #\\a nil)', 'NIL'],
    ['(nstring-upcase :abc)', ':ABC'], ['(make-string 1 :initial-element 0)', '0'],
  ]) assert.deepEqual(run(`(handler-case ` + input + ` (type-error (c)
        (values (type-error-datum c)
                (typep (type-error-datum c) (type-error-expected-type c)))))`), [datum,'NIL'], input);
  s.world.heap.verify();
});
