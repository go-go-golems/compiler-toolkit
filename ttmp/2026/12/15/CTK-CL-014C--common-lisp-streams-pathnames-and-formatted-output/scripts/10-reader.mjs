import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const forms = [
  '(read-from-string "  12  3")',
  '(read-from-string "  12  3" t nil :preserve-whitespace t)',
  '(read-from-string "(a)  b")',
  '(read-from-string "😀  xyz" t nil :start 3 :end 5)',
  '(read-from-string " xx " nil :none :start 3)',
  '(with-input-from-string (s "a b c") (values (read-preserving-whitespace s) (read-char s) (read s) (read-char s)))',
  '(with-input-from-string (s "a b]c") (let ((*readtable* (copy-readtable))) (set-syntax-from-char #\\] #\\)) (values (read-delimited-list #\\] s) (read s))))',
  '(let ((*read-base* 16)) (values (read-from-string "1e2") (read-from-string "10.") (read-from-string "3/a")))',
  '(let ((*read-base* 2)) (values (read-from-string "11") (read-from-string "2") (read-from-string "1.5")))',
  '(let ((*read-suppress* t)) (read-from-string "#.(error 1) x"))',
  '(let ((*readtable* (copy-readtable))) (set-macro-character #\\! (lambda (s c) (declare (ignore s c)) (values))) (read-from-string "!a "))',
  '(let ((*readtable* (copy-readtable))) (set-macro-character #\\! (lambda (s c) (declare (ignore c)) (read s t nil t))) (read-from-string "!a "))',
  '(let ((*readtable* (copy-readtable))) (make-dispatch-macro-character #\\!) (set-dispatch-macro-character #\\! #\\x (lambda (s c n) (declare (ignore s)) (list c n))) (read-from-string "!23x"))',
  '(let ((*readtable* (copy-readtable))) (set-syntax-from-char #\\! #\\#) (read-from-string "!xF "))',
  '(let ((*readtable* (copy-readtable))) (set-syntax-from-char #\\! #\\Space) (read-from-string "!2!3"))',
  '(let ((p (read-from-string "#1=(9 . #1#)"))) (eq p (cdr p)))',
  '(handler-case (read-from-string "(1" nil :none) (end-of-file (e) (streamp (stream-error-stream e))))',
  '(handler-case (read-from-string ")") (reader-error (e) (streamp (stream-error-stream e))))',
  '(let ((*read-eval* nil)) (handler-case (read-from-string "#.(+ 1 2)") (reader-error () :blocked)))',
  '(let ((*features* (list :a :b))) (read-from-string "#+(and a b) 4"))',
  '(let ((*readtable* (copy-readtable))) (set-macro-character #\\! (get-macro-character #\\\')) (read-from-string "!foo"))',
  '(let ((*readtable* (copy-readtable))) (set-dispatch-macro-character #\\# #\\z (get-dispatch-macro-character #\\# #\\X)) (read-from-string "#zff"))',
];
const source = '(setq *print-pretty* nil)\n' + forms.map(form =>
  '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n');
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
  {input: source, encoding: 'utf8'}).trim().split('\n');
console.log(JSON.stringify({ reference }));
assert.equal(reference.length, forms.length);

await import('../../../../../../apps/common-lisp/test/reader.test.ts');
await import('../../../../../../apps/common-lisp/test/reader-cursor.test.ts');
