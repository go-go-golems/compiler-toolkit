import { execFileSync } from 'node:child_process';
import { compare } from './01-compare.mjs';
import assert from 'node:assert/strict';
const forms = [
  '(let ((s (make-string-input-stream "abXYZ" 2 4))) (values (file-position s) (char-code (read-char s)) (file-position s)))',
  '(let ((s (make-string-input-stream "abXYZ" 2 4))) (values (not (null (file-position s :start))) (file-position s) (char-code (read-char s)) (not (null (file-position s :end))) (file-position s)))',
  '(let ((s (make-string-output-stream))) (write-string "abc" s) (values (file-position s) (file-position s 1) (get-output-stream-string s) (file-position s)))',
  '(let ((s (make-string-input-stream "X"))) (close s) (values (input-stream-p s) (output-stream-p s) (handler-case (read-char s) (stream-error () :closed)) (streamp s) (open-stream-p s)))',
  '(let ((s (make-string-input-stream "Y"))) (values (stream-element-type s) (stream-external-format s) (interactive-stream-p s)))',
  '(let ((s (make-broadcast-stream))) (values (stream-element-type s) (file-length s) (file-string-length s "abc") (file-position s) (fresh-line s)))',
  '(let ((s (make-concatenated-stream))) (values (stream-element-type s) (listen s) (read-char s nil :end)))',
  '(let ((s (make-string-input-stream ""))) (values (read-char-no-hang s nil :done) (peek-char nil s nil :none) (read-line s nil nil)))',
  '(let* ((in (make-string-input-stream "ab")) (out (make-string-output-stream)) (echo (make-echo-stream in out))) (list (char-code (peek-char nil echo)) (get-output-stream-string out) (char-code (read-char echo)) (get-output-stream-string out)))',
  '(let* ((s (make-concatenated-stream (make-string-input-stream "x") (make-string-input-stream "y")))) (values (length (concatenated-stream-streams s)) (char-code (read-char s)) (length (concatenated-stream-streams s)) (listen s) (length (concatenated-stream-streams s))))',
  '(let ((s (make-string-output-stream))) (values (fresh-line s) (char-code (write-char #\\a s)) (fresh-line s) (fresh-line s)))',
  '(let ((s (make-string-input-stream "xy"))) (clear-input s) (read-char s nil :end))',
  '(let ((s (make-string-output-stream))) (write-string "xy" s) (clear-output s) (get-output-stream-string s))',
  '(let ((s (make-string-output-stream))) (with-open-stream (x s) (values 2 3)))',
  '(let* ((x (make-string-input-stream "a")) (out (make-string-output-stream)) (s (make-two-way-stream x out))) (values (stream-element-type s) (stream-external-format s)))',
  '(with-input-from-string (s "a") (let ((*standard-input* s)) (list (read-char nil) (read-char nil nil nil))))',
];
const src = '(setq *print-pretty* nil)\n' + forms.map(x =>
  '(format t "~S~%" (handler-case (multiple-value-list ' + x + ') (error (c) (list :error (type-of c)))))').join('\n');
const ref = execFileSync('sbcl', ['--noinform','--no-sysinit','--no-userinit','--disable-debugger','--script'],
  { encoding: 'utf8', input: src }).trimEnd().split('\n');
assert.equal(ref.length, forms.length);
compare(forms, ref);
