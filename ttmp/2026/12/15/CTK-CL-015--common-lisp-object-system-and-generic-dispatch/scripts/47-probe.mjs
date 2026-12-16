import { execFileSync } from 'node:child_process';
import { getHeapStatistics } from 'node:v8';
import { PerformanceObserver } from 'node:perf_hooks';

const observer = new PerformanceObserver(() => {});
observer.observe({ entryTypes: ['gc'] });
console.log('NODE', process.versions.node, typeof getHeapStatistics().total_allocated_bytes, typeof process.resourceUsage().maxRSS,
    typeof process.cpuUsage().user, observer.takeRecords().length);
observer.disconnect();
console.log('PYTHON', execFileSync('python3', ['-c', `import os, subprocess, time
p = subprocess.Popen(['true'])
pid, raw, usage = os.wait4(p.pid,0)
p.returncode = os.waitstatus_to_exitcode(raw)
print(p.returncode, type(usage.ru_maxrss).__name__,type(time.perf_counter_ns()).__name__)`], { encoding:'utf8' }).trim());
console.log('SBCL', execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'], {
  input: `(let* ((count 0) (hook (lambda () (incf count))))
 (push hook sb-ext:*after-gc-hooks*)
 (sb-ext:gc :full t)
 (setf sb-ext:*after-gc-hooks* (remove hook sb-ext:*after-gc-hooks*))
 (format t "~A ~A ~A ~A ~A ~A ~A~%" (lisp-implementation-version) count internal-time-units-per-second
   (numberp sb-ext:*gc-run-time*) (integerp (sb-ext:get-bytes-consed)) (integerp (sb-kernel:dynamic-usage))
   (integerp (get-internal-run-time))))`,
  encoding: 'utf8'
}).trim());

import { serialize, deserialize } from 'node:v8';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { CompiledFile } from '../../../../../../apps/common-lisp/src/world/unit.ts';
import { Session } from '@go-go-golems/ctk-common-lisp';
const tmp = mkdtempSync('/tmp/ctk-compiled-pair-');
try {
  const source = '(defun counter-probe (x) (1+ x))';
  const s = new Session();
  const file = s.compile(source);
  const [id, units, literals] = deserialize(serialize([file.file, file.units, file.literals]));
  const other = new Session();
  other.load(new CompiledFile(id, units, literals));
  const value = other.world.heap.integerValue(other.evaluate('(counter-probe 41)')[0]);
  if (value !== 42n) throw Error('incorrect reloaded program');
  console.log('V8', typeof other.world.heap.compact, value);
  s.close();
  other.close();
  writeFileSync(tmp+'/example.lisp', source);
  const output = execFileSync('sbcl', ['--noinform','--no-userinit','--no-sysinit','--disable-debugger','--script'], {
    cwd: tmp, encoding: 'utf8',
    input: `(let ((*compile-verbose* nil) (*compile-print* nil))
      (load (compile-file "example.lisp" :output-file "output.fasl"))
      (format t "FASL ~D~%" (funcall 'counter-probe 41)))`
  });
  if (!output.includes('FASL 42')) throw Error(output);
  console.log(output.trimEnd());
} finally { rmSync(tmp, { recursive:true }); }
