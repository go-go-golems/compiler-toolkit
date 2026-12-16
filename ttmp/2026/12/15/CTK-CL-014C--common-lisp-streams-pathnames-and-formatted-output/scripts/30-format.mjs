import "../../../../../../apps/common-lisp/test/format.test.ts";
import "../../../../../../apps/common-lisp/test/format-numbers.test.ts";
import "../../../../../../apps/common-lisp/test/format-plan.test.ts";
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Compare scalar values. Printed string escaping differs between implementations.
const setup = `(defun tag (s obj colon at &rest args)
  (format s "[~A~A~A/~{~S~^ ~}]" obj colon at args))`;
// CTK-CL-020 gives only ASCII letters case partners. Keep the complete
// observation from each implementation and a separate portable control.
const characterCase = String.raw`(format nil "~:(a-b ~A~) ~@(thIS is IT~) ~:@(åø~)" "hELLO")`;
const programs = [
  String.raw`(format nil "~8,'0D ~:@D ~:B ~@X ~16,5,'-,',,2:R" 12 1000000 127 255 255)`,
  String.raw`(format nil "~R|~:R|~@R|~:@R" 201203 -1040 1994 49)`,
  String.raw`(format nil "~{~A~^, ~}" '(a b c))`,
  String.raw`(format nil "~:{~{~A~^:~}~:^ / ~}" '(((1 2)) ((3 4))))`,
  String.raw`(format nil "~2@{~A~}~A ~:*~A ~0@*~A" 1 2 3)`,
  String.raw`(format nil "~:@{~A~^ and ~A~:^; ~}" '(a b) '(c) '(d e))`,
  String.raw`(format nil "~{~}" "~A~^!" '(1 2 3))`,
  String.raw`(format nil "~? ~@?/~A" "~A~^ignored" '(a) "~A" 'b 'c)`,
  String.raw`(format nil "~[no~;one~:;many~]/~:[no~;yes~] ~@[~A~]" 5 t 17)`,
  characterCase,
  String.raw`(format nil "~A ~A~:P, ~A berr~:@P. ~:A ~:S" 2 'test 1 nil nil)`,
  String.raw`(format nil "~,'.,v,#,4:@/tag/" #\! 'item 'unused)`,
  String.raw`(format nil "~v,v,v,vA ~5@A ~'🌍/cl-user::tag/" 8 3 1 #\. "ab" :c :d)`,
  String.raw`(format nil "~:C ~@C ~C" #\Space #\X #\λ)`,
  String.raw`(format nil "a~2&b~3%~2|~~")`,
  String.raw`(format nil "a~7Tb~2,4@Tc")`,
  String.raw`(format nil "~10<~A~;~A~> ~10:<~A~> ~10@<~A~>" 42 3 4 5)`,
  String.raw`(format nil "~10,2,1,'.:@<a~;b~>")`,
  String.raw`(format nil "~10<~A~;~A~;~^~A~>" 17 19)`,
  String.raw`(format nil "~10,3F ~8,2@F ~6,2,0,'*F" 1.25d0 -13.5 12345.0)`,
  String.raw`(format nil "~10,3,2E ~,3,2,2E ~,2,2,0E" 123.5 23.5 123.0)`,
  String.raw`(format nil "~10,4G|~10,4G|~10,4G" 23.25 123456.0 0.12)`,
  String.raw`(format nil "~2,4,10,'0:@$ ~@F" 73.5 0.0)`,
  String.raw`(format nil "~F|~F|~F|~F|~F" 1 1/8 -0d0 0.1 1.2345d0)`,
  String.raw`(let ((*print-pretty* t) (*print-right-margin* 8)) (format nil "~:<~@{~A~^ ~_~}~:>" '(aa bb cc)))`,
  String.raw`(let ((*print-pretty* t) (*print-right-margin* 8)) (format nil "~:<~@{~A~^ ~:_~}~:>" '(aa bb cc)))`,
  String.raw`(let ((*print-pretty* t) (*print-right-margin* 8)) (format nil "~<|~@;~A ~:@_~A~;!~:>" '(a b)))`,
  String.raw`(with-output-to-string (s) (format s "~S" (funcall (formatter "~A ~A ") s 'first 'second 'third)))`,
  String.raw`(write-to-string '#(1 2 3) :length 2 :base 2 :radix t)`,
  String.raw`(write-to-string '((a (b)) c) :level 2 :case :downcase)`,
  String.raw`(write-to-string '(abc 2 9 1/2) :base 16 :radix t)`,
  String.raw`(write-to-string '(1/2 12 -3) :base 10 :radix t)`,
  String.raw`(princ-to-string (char-code (read-from-string (format nil "~S" #\🌍))))`,
  String.raw`(with-output-to-string (s) (let ((*print-circle* t)) (pprint-fill s '#1=(x . #1#))))`,
  String.raw`(with-output-to-string (s) (let ((*print-circle* t)) (pprint-linear s '(#1=(a b) #1#))))`,
  String.raw`(let ((*print-circle* t)) (format nil "~:<~2@{~W~^ ~}~:>" '#1=(x . #1#)))`,
  String.raw`(format nil "~:<~2@{~W~^ ~}~:>" '(a . b))`,
  String.raw`(let ((*print-pretty* t)) (format nil "~:<~(~A~)~:>" '((HELLO WORLD))))`,
  String.raw`(let ((*print-pretty* t)) (format nil "~:<~(~W ~:@_~W~)~:>" '((A B) (C D))))`,
  String.raw`(let ((*print-pretty* t)) (format nil "~:<~&~A~:>~&X" '(U)))`,
  String.raw`(let ((*print-pretty* t)) (format nil "~:<~4T~A~:>" '(U)))`,
  String.raw`(let ((*print-pretty* t)) (format nil "~:<~10<~A~;~A~>~:>" '((A B) C)))`,
  String.raw`(let ((*print-pretty* t)) (format nil "~:<~:(f~A ~A ~:{~A~}~)~:>" '("IRST" "SECOND" ((third)))))`,
  String.raw`(format nil "~:(a-b ~A~) ~@(thIS is IT~) ~:@(az~)" "hELLO")`,
];
const results = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: setup + '\n' + programs.map(p =>
    '(format t "~{~D~^ ~}~%" (map \'list #\'char-code ' + p + '))').join('\n'),
}).trimEnd().split('\n').map(s => s ? s.split(' ').map(x => String.fromCodePoint(+x)).join('') : '');
assert.equal(results.length, programs.length);
for (const [i, form] of programs.entries()) console.log(JSON.stringify({ form, reference: results[i] }));
const { Session, World, Heap } = await import('@go-go-golems/ctk-common-lisp');
const session = new Session(new World(new Heap({ stress: true, verify: true })));
const failures = [];
try {
  session.evaluate(setup);
  for (const [i, form] of programs.entries()) {
    try {
      const [value] = session.evaluate(form);
      const actual = session.world.heap.text(value);
      if (form === characterCase) {
        console.log('CHARACTER-CASE', JSON.stringify({ case: i, form, reference: results[i], actual }));
        assert.equal(results[i], 'A-B Hello This is it ÅØ');
        assert.equal(actual, 'A-B Hello This is it åø');
        continue;
      }
      if (actual === results[i]) continue;
      if (form.includes('🌍') && results[i].replace('#\\EARTH_GLOBE_EUROPE-AFRICA', '#\\🌍') === actual) {
        console.log('CHARACTER-NAME', JSON.stringify({ case: i, reference: results[i], actual }));
        continue;
      }
      failures.push({ case: i, form, expected: results[i], actual });
    } catch (error) {
      failures.push({ case: i, form, message: error.message });
    }
  }
} finally { session.close(); }
for (const f of failures) console.log('DIFF', JSON.stringify(f));
await import('./30-fields.mjs');
assert.equal(failures.length, 0);
