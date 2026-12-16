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

  test(mode + ' reader, printer and both FORMAT clients share the one-character case rule', t => {
    const pass = fixture(t, mode === 'native');
    pass(String.raw`(let ((letters "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")
                      (others "ßéİµſς水😀"))
      (let ((text (concatenate 'string letters others)))
        (and (not (eq (read-from-string "ß") (read-from-string "SS")))
             (loop for c across text
                   always (string= (string (char-upcase c)) (symbol-name (read-from-string (string c)))))
             (string= (format nil "~:@(~A~)" text) (string-upcase text))
             (string= (format nil (formatter "~(~A~)") text) (string-downcase text))
             (string= (format nil (formatter "~:(~A~)") "élève 3a-BB") (string-capitalize "élève 3a-BB"))
             (string= (format nil "~@(ßéword MORE~)") "ßéWord more")
             (string= (write-to-string (make-symbol "Aİß") :escape nil :case :downcase) "aİß")
             (equal (map 'list #'char-downcase others) (coerce others 'list)))))`);
    pass(String.raw`(let ((*readtable* (copy-readtable nil)))
      (setf (readtable-case *readtable*) :downcase)
      (and (string= (symbol-name (read-from-string "Aİß")) "aİß")
           (string= (write-to-string (make-symbol "aİß") :escape nil :case :upcase) "Aİß")
           (progn (setf (readtable-case *readtable*) :invert)
                  (string= (symbol-name (read-from-string "éAiß|z|")) "éAißz"))
           (string= (symbol-name (read-from-string "éAİß|x|")) "éaİßx")))`);
  });

  test(mode + ' neutral character names and dispatch functions do not alias ASCII letters', t => {
    const pass = fixture(t, mode === 'native');
    pass(String.raw`(let* ((*readtable* (copy-readtable nil))
                       (structure (get-dispatch-macro-character #\# #\s))
                       (custom (lambda (stream sub arg) (declare (ignore stream arg)) sub)))
      (set-dispatch-macro-character #\# #\ſ custom)
      (and (eq structure (get-dispatch-macro-character #\# #\S))
           (eq custom (get-dispatch-macro-character #\# #\ſ))
           (eql #\ſ (read-from-string "#ſ"))
           (null (name-char "ſpace"))
           (eql #\Space (name-char "sPaCe"))))`);
    pass(String.raw`(defun |ß| (s x colon at)
                       (declare (ignore colon at)) (write-string x s))
      (and (string= (format nil "~/ß/" "X") "X")
           (string= (format nil (formatter "~/ß/") "Y") "Y"))`);
  });

  test(mode + ' package and symbol spellings survive the extended readtable token', t => {
    const pass = fixture(t, mode === 'native');
    pass(String.raw`(let ((*readtable* (copy-readtable nil)))
      (dolist (package '("CASE-PORT" "case-port-2" "A|B\\C"))
        (let ((p (make-package package :use nil)))
          (unwind-protect
               (let ((symbols (loop for name in '("A" "a" "MiX" "AA" "ß" "é" "İß" "A.b" "123" "2.0"
                                                "" "a b" "a|b" "x\\Y")
                                    collect (intern name p))))
                 (dolist (visibility '(:internal :external))
                   (when (eq visibility :external) (export symbols p))
                   (dolist (mode '(:upcase :downcase :invert :preserve))
                     (setf (readtable-case *readtable*) mode)
                     (dolist (letter-case '(:upcase :downcase :capitalize))
                       (let* ((text (write-to-string symbols :escape t :readably nil :case letter-case))
                              (copy (read-from-string text))
                              (readable (write-to-string symbols :readably t :case letter-case)))
                         (assert (equal symbols copy))
                         (let ((*readtable* (copy-readtable nil)))
                           (assert (equal symbols (read-from-string readable)))))))))
            (delete-package p))))
      t)`);
  });

  test(mode + ' physical :common components reopen the original Unicode file', t => {
    const pass = fixture(t, mode === 'native');
    pass(String.raw`(loop for (local common) in '(("aß" "Aß") ("aſ" "Aſ") ("Aİ" "aİ")
                                                  ("aé" "Aé") ("MiXß" "MiXß") ("file" "FILE"))
      always
        (let* ((path (make-pathname :directory (list :relative local) :name local :type local :case :local))
               (name (pathname-name path :case :common))
               (copy (make-pathname :directory (pathname-directory path :case :common)
                                    :name name :type (pathname-type path :case :common) :case :common)))
          (ensure-directories-exist path)
          (with-open-file (out path :direction :output :if-exists :supersede :if-does-not-exist :create)
            (write-string local out))
          (and (equal name common) (equal (namestring path) (namestring copy))
               (with-open-file (in copy) (string= (read-line in) local)))))`);
  });

  test(mode + ' paired radices preserve exact values and names that look numeric', t => {
    const pass = fixture(t, mode === 'native');
    pass(`(with-standard-io-syntax
      (let ((items (list 0 -1 16 255 12345678912345678901234567890 -19/255 #c(15 31)
                         (intern "FACE") (intern "1E2") (intern "2.0") (intern "Z") (intern "10.")
                         1.25f0 1.0d-7 0.5d0 1.0f8)))
        (loop for base from 2 to 36 always
          (let ((*read-base* base))
            (and (equal items (disk items :base base :radix nil))
                 (equal items (disk items :base base :radix t)))))))`);
    pass(`(with-standard-io-syntax
      (let ((items (list 0 -255 -19/255 #c(15 31))))
        (loop for base from 2 to 36 always
          (equal items (disk items :base base :radix t)))))`);
  });

  test(mode + ' finite Lisp floats preserve their format, exact values and signed zero', t => {
    const pass = fixture(t, mode === 'native');
    pass(`(with-standard-io-syntax
      (let ((xs (list 0.0f0 -0.0f0 0.0d0 -0.0d0 1.25f0 1.25d0
                      1.0f-3 1.0d-3 1.0d7 1.0f7 1.23456789d100
                      least-positive-single-float least-positive-double-float
                      most-positive-single-float most-positive-double-float)))
        (loop for type in '(single-float double-float) always
          (let* ((*read-default-float-format* type)
                 (copy (disk xs :pretty t :right-margin 2)))
            (and (equal xs copy) (equal (mapcar #'float-sign xs) (mapcar #'float-sign copy))
                 (equal (mapcar #'type-of xs) (mapcar #'type-of copy)))))))`);
  });
}
