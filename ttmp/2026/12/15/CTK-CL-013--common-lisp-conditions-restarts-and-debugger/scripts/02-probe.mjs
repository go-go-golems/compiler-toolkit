import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const probe = join(import.meta.dirname, '02-probe.lisp');
const oracle = execFileSync('sbcl', ['--noinform', '--no-sysinit', '--no-userinit',
  '--disable-debugger', '--script', probe], { encoding: 'utf8' });
let report = '';
const s = new Session().output(text => { report += text; });
s.evaluate(readFileSync(probe, 'utf8'), '02-probe.lisp');
assert.deepEqual(report.trim().split('\n'), oracle.trim().split('\n'));
console.log('SBCL and CTK', report.trim());
s.close();

// Batch submission cannot consume the next form as a debugger command.
const cli = (input, ...opts) => spawnSync(process.execPath,
  ['--conditions=ctk-source', 'apps/common-lisp/src/repl.ts', ...opts], { input, encoding: 'utf8' });
const batch = cli('(unwind-protect (error "bad") (format t "cleanup~%"))\n(+ 20 22)\n');
assert.equal(batch.status, 1, batch.stderr);
assert.match(batch.stderr, /<repl>:\d+: bad/);
assert.deepEqual(batch.stdout.trim().split('\n'), ['cleanup', '42']);
console.log('BATCH', batch.status, batch.stdout.trim(), batch.stderr.trim());
const transcript = cli([
  '(defparameter *x* 1)',
  '(defun fail-here (n) (let ((y (1+ n)) (*x* 12)) (error "λ ~D" y)))',
  '(restart-case (unwind-protect (fail-here 4) (format t "cleanup~%"))',
  '  (supply (x y) :report "Use two inputs" (values (+ x y) *x*)))',
  ':stack', ':locals 0', ':eval *x*', ':invoke 0 *x* (length "a  b")',
  '(let ((n :bad)) (check-type n integer) n)', ':interactive 0', '(+ 40 2)',
  '(restart-case (error "abandon") (unused () 99))', ':abort',
  '(values :after "λ")', '',
].join('\n'), '--interactive');
console.log(transcript.stdout, transcript.stderr);
assert.equal(transcript.status, 0, transcript.stderr);
assert.match(transcript.stdout, /SIMPLE-ERROR λ 5/);
assert.match(transcript.stdout, /SUPPLY  Use two inputs/);
assert.match(transcript.stdout, /FAIL-HERE  <repl>:/);
assert.match(transcript.stdout, /lexical Y = 5/);
assert.match(transcript.stdout, /debug> 12\ndebug> cleanup\n16\n1\n/);
assert.match(transcript.stdout, /New value for N: 42\n/);
assert.match(transcript.stdout, /:AFTER\n"λ"\n/);
assert.match(transcript.stderr, /abandon/);

// One operation per live heap object makes a leak of one object per call
// observable as a doubling. Two identical rounds distinguish initialization
// from retained work. Measure logical words and callbacks, never wall time.
const variants = [
  ['direct', '7', 0],
  ['decline', '(handler-bind ((condition (lambda (c) (declare (ignore c)) (incf callbacks)))) (signal "try") 7)', 1],
  ['returning', '(restart-bind ((choose (lambda (x) (incf callbacks) x))) (invoke-restart (quote choose) 7))', 1],
  ['transfer', '(handler-bind ((error (lambda (c) (declare (ignore c)) (incf callbacks) (invoke-restart (quote choose) 7)))) (restart-case (error "try") (choose (x) (incf callbacks) x)))', 2],
  ['muffle', '(handler-bind ((warning (lambda (c) (incf callbacks) (muffle-warning c)))) (warn "try") 7)', 1],
];
for (const [name, expr, callbacks] of variants) {
  const session = new Session(), { heap } = session.world;
  const out = printer(session.world);
  const sample = () => {
    heap.collect();
    heap.verify();
    const { heap: { objects, usedWords, allocations }, programs, primitives, calls } = session.describe();
    return { objects, usedWords, programs, primitives, allocations, calls };
  };
  session.evaluate(`(defun exercise (n)
    (let ((callbacks 0) (cleanup 0) (sum 0))
      (tagbody again
        (when (zerop n) (go done))
        (incf sum (unwind-protect (progn ` + expr + `) (incf cleanup)))
        (decf n) (go again) done)
      (values sum callbacks cleanup)))`);
  const initial = sample();
  const count = initial.objects;
  const round = () => {
    const packet = session.evaluate('(exercise ' + count + ')').map(value => out.print(value));
    assert.deepEqual(packet, [count * 7, count * callbacks, count].map(String));
    return { ...sample(), packet };
  };
  const first = round(), second = round();
  console.log('RETENTION', JSON.stringify({ name, count, initial, first, second }));
  for (const key of ['objects', 'usedWords', 'programs', 'primitives']) assert.equal(first[key], second[key], name + '/' + key);
  session.close();
}

// Exercise the terminal branch as well as redirected stdin.
const pty = command => spawnSync('script', ['-qec', command, '/dev/null'],
  { input: '(break "stop")\n:interactive 0\n(+ 7 8)\n', encoding: 'utf8' });
const terminal = pty("node --input-type=module -e 'import { isatty } from \"node:tty\"; console.log(\"tty: \" + isatty(0))'");
assert.equal(terminal.status, 0, terminal.stderr);
assert.match(terminal.stdout, /tty: true/);
console.log('PTY detected via node:tty');
const live = pty('node --conditions=ctk-source apps/common-lisp/src/repl.ts');
console.log('PTY', live.stdout, live.stderr);
assert.equal(live.status, 0, live.stderr);
assert.match(live.stdout, /CONTINUE  Return from BREAK\./);
assert.match(live.stdout, /debug> NIL\r?\nCOMMON-LISP-USER> 15/);
