import { mkdtempSync, openSync, constants as f, closeSync, fsyncSync, writeSync, linkSync, renameSync,
  unlinkSync, lstatSync, readdirSync, rmSync, mkdirSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  '(let ((x (make-pathname :name "foo" :type :wild))) (values (wild-pathname-p x) (wild-pathname-p x :type) (wild-pathname-p x :name)))',
  '(progn (setf (logical-pathname-translations "TEST-HOST") (list (list "**;*.*.*" "/root/**/*.*"))) (namestring (translate-logical-pathname "TEST-HOST:AB;CD;EF.LISP.1")))',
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
  for (const [i, form] of forms.entries()) console.log(JSON.stringify({form, expected: rows[i]}));
} finally {
  closeSync(root);
  rmSync(temp, { recursive: true, force: true });
}

for (const mode of ['0', '1']) {
  console.log('CTK-FILE-TEST', mode);
  execFileSync(process.execPath, ['--conditions=ctk-source', '--test', 'apps/common-lisp/test/pathnames.test.ts', 'apps/common-lisp/test/files-provider.test.ts'],
    { stdio: 'inherit', env: { TK_CHECKS: mode } });
}
