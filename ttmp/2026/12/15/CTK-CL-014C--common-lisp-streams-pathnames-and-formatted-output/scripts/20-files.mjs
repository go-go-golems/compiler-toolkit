import { mkdtempSync, openSync, constants as f, closeSync, fsyncSync, writeSync, linkSync, renameSync, readFileSync,
  unlinkSync, lstatSync, readdirSync, rmSync, mkdirSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session } from '../../../../../../apps/common-lisp/src/world/session.ts';
import { printer } from '../../../../../../apps/common-lisp/src/world/printer.ts';
import { memoryFiles } from '../../../../../../apps/common-lisp/src/world/files.ts';
import { memFS } from '@go-go-golems/ctk-run/wasi';

const forms = [
  '(let ((p (pathname "/a/b/name.txt"))) (values (pathname-directory p) (pathname-name p) (pathname-type p) (namestring p)))',
  '(let ((p (pathname "../foo.bar.baz"))) (values (pathname-directory p) (pathname-name p) (pathname-type p)))',
  '(let ((p (pathname ".profile"))) (values (pathname-name p) (pathname-type p)))',
  '(let ((p (parse-namestring "X/ab/c.txtY" nil *default-pathname-defaults* :start 1 :end 10))) (namestring p))',
  '(pathname-match-p "/abc/def/x.lisp" "/**/*.lisp")',
  '(enough-namestring "/a/b/c.txt" "/a/b/x.data")',
  '(let ((p (merge-pathnames "p" "/a/b/c.txt"))) (values (pathname-type p) (namestring p)))',
  '(namestring (translate-pathname "/a/b/c.lisp" "/a/**/*.lisp" "/out/**/*.fasl"))',
  '(namestring (make-pathname :directory (list :absolute "a") :name "b" :type "ext"))',
  '(values (equal #P"/x/A" #P"/x/a") (equalp #P"/x/A" #P"/x/a"))',
  '(let ((p (pathname "/x/a.txt"))) (values (pathname-name p :case :common) (pathname-type p :case :common)))',
  '(let ((x (make-pathname :name "foo" :type :wild))) (values (not (null (wild-pathname-p x))) (not (null (wild-pathname-p x :type))) (wild-pathname-p x :name)))',
  '(progn (setf (logical-pathname-translations "TEST-HOST") (list (list "**;*.*.*" "/root/**/*.*"))) (namestring (translate-logical-pathname "TEST-HOST:AB;CD;EF.LISP.1")))',
  '(multiple-value-bind (path made) (ensure-directories-exist "io/sub/a.txt") (not (null made)))',
  '(multiple-value-bind (path made) (ensure-directories-exist "io/sub/b.txt") (not (null made)))',
  '(with-open-file (f "io/sub/a.txt" :direction :output :if-exists :supersede) (write-string "alpha" f) (values 1 2))',
  '(open "io/sub/a.txt" :direction :output :if-exists nil)',
  '(with-open-file (f "io/sub/a.txt" :direction :output :if-exists :overwrite) (write-char #\\X f) (file-position f))',
  '(with-open-file (f "io/sub/a.txt" :direction :output :if-exists :append) (write-char #\\! f) (file-position f))',
  '(with-open-file (f "io/sub/a.txt") (read-line f))',
  '(with-open-file (f "io/sub/a.txt" :direction :probe) (values (open-stream-p f) (file-namestring f)))',
  '(multiple-value-bind (p old new) (rename-file "io/sub/a.txt" "b.txt") (values (file-namestring p) (file-namestring old) (file-namestring new)))',
  '(values (probe-file "io/sub/a.txt") (not (null (probe-file "io/sub/b.txt"))) (length (directory "io/**/*.txt")))',
  '(catch :quit (with-open-file (f "io/temp" :direction :output) (write-string "drop" f) (throw :quit :aborted)))',
  '(probe-file "io/temp")',
  '(with-open-file (f "io/result.bin" :direction :output :element-type (quote (unsigned-byte 8))) (write-byte 0 f) (write-byte 255 f) (file-position f))',
  '(with-open-file (f "io/result.bin" :element-type (quote (unsigned-byte 8))) (values (file-length f) (read-byte f) (read-byte f) (read-byte f nil :end)))',
];
const temp = mkdtempSync(join(tmpdir(), 'ctk-014c-files-'));
const root = openSync(temp, f.O_DIRECTORY | f.O_NOFOLLOW | f.O_RDONLY);
try {
  const path = name => '/proc/self/fd/' + root + '/' + name;
  mkdirSync(path('directory'));
  const fd = openSync(path('stage'), f.O_NOFOLLOW | f.O_NONBLOCK | f.O_RDWR | f.O_EXCL | f.O_CREAT, 0o600);
  try { writeSync(fd, new Uint8Array([1,2,3])); fsyncSync(fd); } finally { closeSync(fd); }
  linkSync(path('stage'), path('backup'));
  assert.equal(lstatSync(path('stage')).nlink, 2);
  renameSync(path('stage'), path('published'));
  unlinkSync(path('backup'));
  symlinkSync('published', path('link'));
  assert.equal(lstatSync(path('link')).isSymbolicLink(), true);
  assert.deepEqual(readdirSync(path('.')).sort(), ['directory', 'link', 'published']);
  console.log('CTK-FILE-PROBE descriptor-relative publication and enumeration OK');
  const source = '(setq *print-pretty* nil)\n' + forms.map(f => '(format t "~S~%" (multiple-value-list ' + f + '))').join('\n');
  const rows = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'],
    { cwd: temp, input: source, encoding: 'utf8' }).trim().split('\n');
  assert.equal(rows.length, forms.length);
  const memory = memFS(), provider = memoryFiles(memory), session = new Session().files(provider);
  try {
    const out = printer(session.world);
    for (const [i, form] of forms.entries()) {
      const observed = '(' + session.evaluate(form).map(word => out.print(word)).join(' ') + ')';
      console.log(JSON.stringify({form, expected: rows[i], observed}));
      assert.equal(observed, rows[i], form);
    }
    console.log('CTK-FILE-SBCL', forms.length);
    for (const file of ['io/sub/b.txt', 'io/result.bin']) {
      assert.deepEqual(memory.read(file), new Uint8Array(readFileSync(join(temp, file))));
      console.log('CTK-FILE-BYTES', file, [...memory.read(file)]);
    }
  } finally { session.close(); provider.close(); }
} finally {
  closeSync(root);
  rmSync(temp, { recursive: true, force: true });
}

for (const mode of ['0', '1']) {
  console.log('CTK-FILE-TEST', mode);
  execFileSync(process.execPath, ['--conditions=ctk-source', '--test', 'apps/common-lisp/test/pathnames.test.ts', 'apps/common-lisp/test/files-provider.test.ts', 'apps/common-lisp/test/files.test.ts'],
    { stdio: 'inherit', env: { TK_CHECKS: mode } });
}
