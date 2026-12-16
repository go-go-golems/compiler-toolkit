import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { Session, native } from '../src/index.ts';
import { nodeFiles } from '../src/node-files.ts';

const fileIO = `
(defun disk (value &rest options)
  (with-open-file (out "data.sexp" :direction :output :if-exists :supersede :if-does-not-exist :create)
    (apply #'write value :stream out :readably t options))
  (with-open-file (in "data.sexp")
    (let ((*read-eval* nil))
      (prog1 (read in) (assert (eq :end (read in nil :end)))))))`;

function fixture(t: TestContext, generated: boolean) {
  const root = mkdtempSync(join(tmpdir(), 'ctk-readable-'));
  const files = nodeFiles(root), session = new Session().files(files);
  t.after(() => { session.close(); files.close(); rmSync(root, { recursive: true, force: true }); });
  if (generated) session.use(native(nativeWindow));
  session.evaluate(fileIO);
  return (source: string) => {
    const result = session.evaluate(source, 'readability.lisp');
    assert.equal(session.describe().native.invocations > 0, generated);
    assert.deepEqual(result, [session.world.t], source);
  };
}

for (const mode of ['vm', 'native']) {
  test(mode + ' preserves literal Space exactly at the flat layout width and after a split', t => {
    const pass = fixture(t, mode === 'native');
    pass(String.raw`(with-standard-io-syntax
      (let* ((x (list #\Space 123))
             (width (length (write-to-string x))))
        (loop for margin in (list 2 (1- width) width)
              always (equal x (disk x :pretty t :right-margin margin)))))`);
    pass(String.raw`(with-standard-io-syntax
      (let* ((cell (list #\Space #\Newline #\| #\\ #\) #\😀))
             (fresh (make-symbol "a:ß"))
             (x (vector cell cell fresh fresh "quote\" and slash\\
next line"))
             (copy (disk x :pretty t :right-margin 2)))
        (and (equal cell (aref copy 0)) (eq (aref copy 0) (aref copy 1))
             (eq (aref copy 2) (aref copy 3)) (null (symbol-package (aref copy 2)))
             (string= "a:ß" (symbol-name (aref copy 2)))
             (equal (aref x 4) (aref copy 4)))))`);
    pass(String.raw`(let ((x (list #\Space 1)))
      (setf (cddr x) x)
      (let ((copy (disk x :pretty t :right-margin 2 :circle t)))
        (and (eq copy (cddr copy)) (eql #\Space (car copy)) (eql 1 (cadr copy)))))`);
  });

  test(mode + ' every standard character and non-ASCII samples survive UTF-8 stream readback', t => {
    const pass = fixture(t, mode === 'native');
    pass(String.raw`(with-standard-io-syntax
      (let ((chars (append (list #\Newline)
                           (loop for code from 32 to 126 collect (code-char code))
                           (list #\Tab #\Page #\Return #\Backspace #\Rubout (code-char 0)
                                 #\ß #\é #\水 #\😀 (code-char 160) (code-char 769)))))
        (and (equal chars (disk chars)) (equal chars (disk chars :pretty t :right-margin 2)))))`);
  });

  test(mode + ' nested writers preserve literal blanks while conditional breaks remove padding', t => {
    const pass = fixture(t, mode === 'native');
    pass(String.raw`(let ((*print-pretty* t) (calls 0))
      (let ((text (with-output-to-string (out)
                    (pprint-logical-block (out nil :prefix "(" :suffix ")")
                      (incf calls)
                      (write #\Space :stream out :pretty nil)
                      (write-string "   " out)
                      (pprint-newline :mandatory out)
                      (format out "~@C" #\Space)
                      (pprint-newline :mandatory out)
                      (format out (formatter "~@C") #\Space)
                      (pprint-newline :mandatory out)
                      (write-char #\1 out)))))
        (and (= calls 1) (equal (list #\Space #\Space #\Space 1) (read-from-string text))
             (eql (position #\Newline text) 4))))`);
    pass(String.raw`(let ((*print-pretty* t))
      (string= (with-output-to-string (s)
                 (pprint-logical-block (s nil)
                   (write-string "A  " s) (pprint-newline :mandatory s)
                   (write-string "B  " s) (terpri s)))
               (format nil "A~%B  ~%")))`);
  });
}
