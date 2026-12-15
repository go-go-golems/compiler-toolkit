import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Heap, World, Session, printer } from '@go-go-golems/ctk-common-lisp';

// Callback counts and partially written destinations on exit are observations.
// Only compare results that have portable meanings.
const observations = [
  "(let ((log nil)) (values (merge 'list (list 1) (list 2) (lambda (x y) (push (list x y) log) (< x y))) (reverse log)))",
  "(let ((log nil)) (values (merge 'list (list 2) (list 1) (lambda (x y) (push (list x y) log) (< x y))) (reverse log)))",
  "(let ((log nil)) (values (merge 'list (list 1) (list 1) (lambda (x y) (push (list x y) log) (< x y))) (reverse log)))",
  "(let ((v (make-array 4 :fill-pointer 2 :initial-element 9))) (catch 'stop (map-into v (lambda (n) (if (= n 2) (throw 'stop n) n)) '(1 2 3))) (values (fill-pointer v) (aref v 0) (aref v 1)))",
  "(let ((v (make-array 4 :fill-pointer 3 :initial-contents '(1 2 3 4)))) (catch 'stop (delete-if (lambda (n) (if (= n 2) (throw 'stop n) t)) v)) (values (fill-pointer v) v))",
];

// Three positions are sufficient for an overlapping two-element match.
// Use unequal capacities and include identical, unequal and empty windows.
const comparisons = [];
const a = [1, 1, 0], b = [1, 1, 1, 0];
function* ranges(seq) {
  for (let start = 0; start <= seq.length; start++)
    for (let end = start; end <= seq.length; end++) yield [start, end];
}
for (const reverse of ['nil', 't']) {
  for (const [i, j] of ranges(a)) {
    for (const [k, l] of ranges(b)) {
      const args = "'(" + a.join(' ') + ') #(' + b.join(' ') +
        ') :start1 ' + i + ' :end1 ' + j + ' :start2 ' + k + ' :end2 ' + l + ' :from-end ' + reverse;
      comparisons.push('(values (search ' + args + ') (mismatch ' + args + '))');
    }
  }
  for (const [i, j] of ranges(b)) {
    const args = "'(" + b.join(' ') + ') :start ' + i + ' :end ' + j + ' :from-end ' + reverse;
    comparisons.push('(remove-duplicates ' + args + ')');
  }
}
const cases = [...observations, ...comparisons];
const reference = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger', '--script'], {
  encoding: 'utf8', input: '(setq *print-pretty* nil)\n' + cases.map(form =>
    '(format t "~s~%" (multiple-value-list ' + form + '))').join('\n'),
}).trim().split('\n');
assert.equal(reference.length, cases.length);
const session = new Session(new World(new Heap({ verify: true })));
const output = printer(session.world);
let failures = 0;
try {
  for (const [i, form] of cases.entries()) {
    const packet = session.evaluate(form).map(x => output.print(x));
    const actual = packet.length ? '(' + packet.join(' ') + ')' : 'NIL';
    if (i < observations.length || actual !== reference[i]) console.log(JSON.stringify({ form, actual, reference: reference[i] }));
    if (i >= observations.length && actual !== reference[i]) failures++;
  }
} finally { session.close(); }
console.log(JSON.stringify({ observations: observations.length, comparisons: comparisons.length, failures }));
assert.equal(failures, 0);
