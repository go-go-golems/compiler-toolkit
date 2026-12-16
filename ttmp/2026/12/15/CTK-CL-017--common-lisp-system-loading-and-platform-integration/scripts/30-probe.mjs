// Capability checks only. Clock readings themselves are not benchmarks.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import { Session, printer } from '@go-go-golems/ctk-common-lisp';
const s = new Session();
try {
  const show = printer(s.world);
  const forms = "(values (fboundp 'provide) (fboundp 'require) (boundp '*modules*) " +
    "(fboundp 'get-internal-real-time) (fboundp 'lisp-implementation-type) (fboundp 'dribble))";
  console.log('platform bindings',s.evaluate(forms).map(x=>show.print(x)));
  const start = process.hrtime.bigint();
  const {user,system} = process.cpuUsage();
  assert(Number.isSafeInteger(user + system));
  const wait = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  assert.equal(Atomics.wait(wait,0,0,0),'timed-out');
  assert(process.hrtime.bigint() >= start);
  console.log('host',process.platform,process.arch,'process CPU microseconds, real nanoseconds, Atomics.wait zero accepted');
  const run = execFileSync('sbcl',['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'],{
    encoding:'utf8',
    input:`(let ((*modules* nil))
      (provide :ab) (provide "AB") (provide "ab")
      (format t "~S ~S~%" *modules* (require :ab)))
    (dolist (zone '(0 5 -11/2 1/60))
      (format t "~S~%" (multiple-value-list (decode-universal-time 0 zone))))`,
  });
  console.log('reference',run);
} finally { s.close(); }
