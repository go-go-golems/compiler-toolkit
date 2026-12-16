// Characterize the five remaining environmental names without contacting an editor.
import { execFileSync } from 'node:child_process'
import { Session, printer } from '@go-go-golems/ctk-common-lisp'

const sample = String.raw`
(format t "Macros ~S / ED ~S / virtual home ~S~%"
        (mapcar (lambda (name) (not (null (macro-function name)))) '(time trace untrace))
        (not (null (fboundp 'ed))) (user-homedir-pathname))
`
const s = new Session()
try {
  s.output(text => process.stdout.write(text))
  console.log('CTK')
  s.evaluate(sample)
  const show = printer(s.world)
  console.log('Compiled closure and accessor identities', s.evaluate(`
    (defun report-value (x) (values x x))
    (defun (setf report-value) (v x) (setf (car x) v))
    (values (eq #'report-value (fdefinition 'report-value))
            (eq #'(setf report-value) (fdefinition '(setf report-value))))`).map(w => show.print(w)))
} finally { s.close() }

console.log('SBCL')
console.log(execFileSync('sbcl', ['--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: sample + String.raw`
(assert (equal "/" (namestring (user-homedir-pathname))))
(let* ((received nil)
       (capture (lambda (request) (push request received) t))
       (sb-ext:*ed-functions* (list capture)))
  (assert (eq (first sb-ext:*ed-functions*) capture))
  (ed 'report-value)
  (assert (equal received '(report-value)))
  (format t "Editor grant delivered ~S~%" received))
(defun report-value (x) (values x x))
(let* ((*trace-output* (make-string-output-stream))
       (before #'report-value))
  (trace report-value)
  (assert (equal (trace) '(report-value)))
  (assert (equal (multiple-value-list (time (apply #'report-value '(7)))) '(7 7)))
  (format t "Definition still EQ ~S / trace output present ~S~%"
          (eq before #'report-value) (plusp (length (get-output-stream-string *trace-output*))))
  (untrace))
`
}))
