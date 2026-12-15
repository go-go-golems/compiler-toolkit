import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, openSync, constants as flags, symlinkSync, closeSync, readSync, writeSync, fstatSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memFS } from '@go-go-golems/ctk-run/wasi';

const forms = [
  '(with-input-from-string (s (format nil "α~%β")) (list (multiple-value-list (read-line s)) (multiple-value-list (read-line s)) (multiple-value-list (read-line s nil :done))))',
  '(with-input-from-string (s "😀 X") (read-char s) (values (file-position s) (char-code (peek-char t s)) (file-position s)))',
  '(with-input-from-string (s "12 a") (values (read s) (char-code (read-char s))))',
  '(with-input-from-string (s "12 a") (values (read-preserving-whitespace s) (char-code (read-char s))))',
  '(read-from-string "12  a")',
  '(read-from-string "12  a" t nil :preserve-whitespace t)',
  '(let ((index -1)) (values (with-input-from-string (s "XYab" :start 2 :index index) (char-code (read-char s))) index))',
  "(let ((out (make-array 6 :element-type 'character :fill-pointer 1 :initial-element #\\x))) (values (multiple-value-list (with-output-to-string (s out) (write-string \"y\" s) (values 2 3))) out))",
  '(let ((s (make-string-output-stream))) (write-string "α" s) (values (get-output-stream-string s) (get-output-stream-string s)))',
  '(let* ((i (make-string-input-stream "ab")) (o (make-string-output-stream)) (s (make-echo-stream i o))) (unread-char (read-char s) s) (read-char s) (close s) (values (get-output-stream-string o) (open-stream-p i) (open-stream-p o)))',
  "(with-input-from-string (s \"XYZ\") (let ((a (list 1 2 3 4))) (values (read-sequence a s :start 2) (char-code (third a)) (char-code (fourth a)) (char-code (read-char s)))))",
  '(let ((v (make-string-output-stream))) (values (fresh-line v) (close v) (open-stream-p v)))',
  '(let ((p (merge-pathnames "part.csv" "/work/run/report.txt"))) (values (namestring p) (pathname-name p) (pathname-type p) (pathname-directory p)))',
  '(pathname-match-p "/a/b/z.lisp" "/a/**/*.lisp")',
  "(format nil \"~{~A~^, ~}\" '(red green))",
  "(format nil \"~:[none~;~:*~D item~:P~]\" 2)",
  "(let ((s (make-string-output-stream))) (values (funcall (formatter \"~A~D\") s 'ok 2 'unused) (get-output-stream-string s)))",
  '(let ((*readtable* (copy-readtable))) (set-macro-character #\\! (lambda (s c) (declare (ignore c)) (list :tag (read s t nil t)))) (read-from-string "!7"))',
  '(with-input-from-string (s "ab") (read-char s) (unread-char #\\a s) (values (listen s) (char-code (read-char-no-hang s)) (file-position s)))',
];
const source = '(setq *print-pretty* nil)\n' + forms.map(f => '(format t "~S~%" (multiple-value-list ' + f + '))').join('\n');
const lines = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
  { encoding: 'utf8', input: source }).trimEnd().split('\n');
assert.equal(lines.length, forms.length);
for (const [i, form] of forms.entries()) console.log(JSON.stringify({ form, reference: lines[i] }));

const mem = memFS();
const bytes = new TextEncoder().encode('😀');
mem.write('a/b', bytes);
assert.equal(mem.root.entries.get('a').kind, 'dir');
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
assert.equal(decoder.decode(mem.read('a/b')), '😀');
assert.throws(() => decoder.decode(bytes.subarray(1)));
const root = mkdtempSync(join(tmpdir(), 'ctk-014c-'));
const fds = [];
const open = (p, mode) => { const fd = openSync(p, mode); fds.push(fd); return fd; };
try {
  const fd = open(root, flags.O_RDONLY | flags.O_DIRECTORY | flags.O_NOFOLLOW);
  const path = name => '/proc/self/fd/' + fd + '/' + name;
  const file = open(path('file'), flags.O_RDWR | flags.O_CREAT | flags.O_EXCL | flags.O_NOFOLLOW);
  assert.equal(fstatSync(file).isFile(), true);
  assert.equal(writeSync(file, bytes, 0, bytes.length, 0), 4);
  const target = new Uint8Array(4);
  assert.equal(readSync(file, target, 0, target.length, 0), 4);
  assert.deepEqual(target, bytes);
  symlinkSync('file', path('link'));
  assert.throws(() => open(path('link'), flags.O_RDONLY | flags.O_NOFOLLOW), { code: 'ELOOP' });
  console.log('HOST MemFS bytes=4 UTF-8=fatal descriptor-relative create/read/write symlink=ELOOP');
} finally {
  for (const fd of fds.reverse()) closeSync(fd);
  rmSync(root, { recursive: true, force: true });
}
await import('./01-edge.mjs');
