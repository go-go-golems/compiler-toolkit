import assert from 'node:assert/strict';
import test from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileSource } from '../src/index.ts';
import type { Value } from '../src/index.ts';

const ch = (character: string) => ({ character });
const str = (string: string) => ({ string });
const cases: [string, Value[]][] = [
  [String.raw`(values (char-upcase #\ß) (char-downcase #\İ)
      (string-upcase "ßéİµſς水😀az") (string-downcase "ßéİµſς水😀AZ")
      (string-capitalize "élève foo-bar"))`,
    [ch('ß'), ch('İ'), str('ßéİµſς水😀AZ'), str('ßéİµſς水😀az'), str('éLèVe Foo-Bar')]],
  [String.raw`(values #\sPaCe #\u+0000 #\LineFeed)`, [ch(' '), ch('\0'), ch('\n')]],
  [String.raw`(values 'a #\a #\A "a" "" #\space #\Newline)`,
    ['A', ch('a'), ch('A'), str('a'), str(''), ch(' '), ch('\n')]],
  [String.raw`(values #\; #\( #\) #\" #\\ #\' #\Tab)`,
    [';', '(', ')', '"', '\\', "'", '\t'].map(ch)],
  [String.raw`(values "A;\"b\\c" "x
y" "a\nb")`, [str('A;"b\\c'), str('x\ny'), str('anb')]],
  [String.raw`(values (char "x🦉z" 1) (length "x🦉z") (char-code #\🦉) (code-char 129417))`,
    [ch('🦉'), 3n, 129417n, ch('🦉')]],
  [String.raw`(values (string :word) (symbol-name 'said) (character :z) (string #\a))`,
    [str('WORD'), str('SAID'), ch('Z'), str('a')]],
  [String.raw`(values (consp #\a) (consp "a") (symbolp "A") (characterp 'a) (stringp "a"))`,
    ['NIL', 'NIL', 'NIL', 'NIL', 'T']],
  [String.raw`(values (char/= #\a #\b #\a) (char-not-equal #\A #\b #\a) (char<= #\a #\a #\b)
       (char-lessp #\A #\b #\C) (char= #\a #\A))`, ['NIL', 'NIL', 'T', 'T', 'NIL']],
  [String.raw`(values (digit-char 15 16) (digit-char-p #\f 16) (digit-char-p #\F 15)
       (digit-char 10) (digit-char-p #\@ 36))`, [ch('F'), 15n, 'NIL', 'NIL', 'NIL']],
  [String.raw`(values (standard-char-p #\Newline) (graphic-char-p #\Tab)
      (alphanumericp #\0) (alpha-char-p #\0) (upper-case-p #\Z) (char-downcase #\Z))`,
    ['T', 'NIL', 'T', 'NIL', 'T', ch('z')]],
  [String.raw`(let ((x "a") (y (copy-seq "a")))
     (values (eq x y) (equal x y) (tree-equal x y) (equalp '("A" #\b) '("a" #\B))))`,
    ['NIL', 'T', 'NIL', 'T']],
  ['(values (string= "abc" "abc") (string/= "zzabc" "abd" :start1 2) (string< "" "a") (string>= "ab" "ab"))',
    ['T', 4n, 0n, 2n]],
  ['(values (string-not-lessp "0AbC3" "xab" :start2 1 :start1 1 :end1 3) (string-lessp "a" "B"))', [3n, 0n]],
  ['(values (string-upcase "aBcde" :start 1 :end 4) (string-capitalize "abc 3a-BB" :start 1))',
    [str('aBCDe'), str('aBc 3a-Bb')]],
  ['(values (subseq "🦉xy" 1 3) (reverse "x🦉z") (copy-seq nil) (subseq \'(1 2 3) 1 2))',
    [str('xy'), str('z🦉x'), 'NIL', { car: 2n, cdr: 'NIL' }]],
  [String.raw`(let ((x 0)) (values (make-string 2 :initial-element (progn (incf x) #\a)
         :initial-element (progn (incf x) #\b)) x))`, [str('aa'), 2n]],
  [String.raw`(let ((x (make-string 2 :initial-element #\a)) (i 0))
     (values (setf (schar (progn (incf i) x) (1- i)) #\B) x))`, [ch('B'), str('Ba')]],
  [String.raw`(catch :end (string= "x" (throw :end (values "y" #\z))))`, [str('y'), ch('z')]],
];
for (const [source, expected] of cases) test(source, () => {
  const app = compileSource(source);
  const vm = instantiate(app.program);
  const raw = vm.invoke('run', []);
  assert.deepEqual(app.decode(raw, vm.mem0().dv).values, expected);
});

test('a string spanning two pages retains identity through conses and repeated calls', () => {
  const n = 65536 / 8; // character slots alone fill one page, leaving the header in another
  const app = compileSource(String.raw`(defun main (n)
    (let ((s (make-string n :initial-element #\a)))
      (setf (char s (1- n)) #\Z)
      (values s (cons s nil) (subseq s (- n 2)))))`);
  const vm = instantiateWeb(wasmBinary(app.program));
  for (const size of [n, 2 * n]) {
    const raw = (vm.exports.run as (x: bigint) => unknown[])(app.encode(BigInt(size))[0]);
    const view = new DataView((vm.exports.memory as { buffer: ArrayBuffer }).buffer);
    const [s, pair, end] = app.decode(raw, view).values;
    assert.deepEqual(s, str('a'.repeat(size - 1) + 'Z'));
    assert(typeof pair === 'object' && 'car' in pair);
    assert.equal(pair.car, s);
    assert.deepEqual(end, str('aZ'));
  }
});

test('entry resolution and character names cannot alias ASCII through Unicode expansion', () => {
  assert.throws(() => compileSource('(defun ss () 1)', { entry: 'ß' }), /unknown entry ß/);
  assert.throws(() => compileSource(String.raw`#\ſpace`), /unsupported token/);
});

test('reader diagnostics keep source positions across a literal newline', () => {
  assert.throws(() => compileSource('("a\nb"\n "oops', { file: 'x.lisp' }), /x.lisp:3:2: expected closing quote/);
  assert.throws(() => compileSource('#\\'), /expected a character/);
  assert.throws(() => compileSource('#.(print "bad")'), /unsupported token/);
});
