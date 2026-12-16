"""Exercise the same pinned SQLite and Lisp sources in three independent runtimes.
The check suites verify the protocol without clocks. Only uu.sh requests timings.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import shutil
import subprocess
import sys
import time

here = Path(__file__).resolve().parent
source = Path(sys.argv[1]).resolve()
trial = sys.argv[2]
timed = trial == 'measure'
label, commit = sys.argv[3:] if timed else ('check', 'local')
engines = ['vm', 'native', 'sbcl']
names = 'rows nested commits aborts nulls empties characters octets digest'.split()
# One row in the short query. Transaction scan over all octet values plus two
# rows for the sentinel and the nested aggregate. 254 nonempty labels, each
# two hex characters and two Unicode scalars of three and four UTF-8 octets.
cases = {
    'short': [1, 0, 0, 0, 0, 0, 0, 0, 42],
    'transaction': [256+2, 1, 1, 1, 1, 1, 254*4, 254*9, sum(range(256))],
}

def clock():
    return time.perf_counter_ns() if timed else 0

def run(engine, rotation, order, root):
    def emit(phase, **fields):
        line = dict(engine=engine, rotation=rotation, order=order, commit=commit,
                    label=label, version=version, phase=phase, **fields)
        print(json.dumps(line, separators=(',', ':')), flush=True)

    def read(op):
        for line in proc.stdout:
            if line.startswith('PACKET '):
                _, command, *parts = line.strip().split()
                assert command == op, (op, line)
                return parts
            print(engine, line.rstrip(), file=sys.stderr)
        raise RuntimeError((engine, rotation, op, 'worker quit early'))

    def send(line):
        proc.stdin.write(line+'\n')
        proc.stdin.flush()

    def exercise(case, phase, reps=1):
        tx, audit = case == 'transaction', phase == 'audit'
        start = clock()
        send(f'{int(tx)} {reps} {int(audit)}')
        *answers, stats = read('RUN')
        wall = clock()-start
        totals = list(map(int, answers))
        wanted = [n*reps for n in cases[case]]
        assert totals == wanted, (engine, phase, case, totals, wanted)
        data = json.loads(stats)
        peak = 2 if tx else 1
        samples = [[1, 0, 0], [1, peak, peak], [1, 0, 0], [0, 0, 0]]
        assert data['samples'] == (samples if audit else []), (engine, phase, case, data)
        if engine == 'native':
            assert data['native_invocations'] > 0, (engine, phase, case, data)
        emit(phase, case=case, reps=reps, wall_us=wall/1000, **dict(zip(names, totals)), **data)
        return wall

    shutil.copyfile(here/'39h-workload.lisp', root/'39h-workload.lisp')
    if timed:
        (root/'measure').touch()
    if engine == 'sbcl':
        shutil.copyfile(here/'39g-alien.lisp', root/'39g-alien.lisp')
        shutil.copyfile(here.parents[5]/'apps/common-lisp/src/foreign/sqlite.lisp', root/'sqlite.lisp')
        cmd = ['sbcl', '--noinform', '--no-sysinit', '--no-userinit', '--disable-debugger',
               '--script', here/'39h-sbcl.lisp']
    else:
        cmd = ['node', '--conditions=ctk-source', '--stack-size=4000', here/'39h-ctk.mjs',
               engine, source, trial]
    start = clock()
    if engine == 'sbcl':
        subprocess.run(['bash', here/'39g-build.sh', '-O2', source], cwd=root, check=True)
    proc = subprocess.Popen(cmd, cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        version, = read('BOUND')
        emit('bind', wall_us=(clock()-start)/1000)
        start = clock()
        send('LOAD')
        cpu, = read('READY')
        emit('load', wall_us=(clock()-start)/1000, cpu_us=int(cpu))
        for case in cases:
            exercise(case, 'first')
            exercise(case, 'second')
            exercise(case, 'audit')
            count = 1
            # As in the ASDF comparison, 1 ms of scheduling noise contributes at
            # most 1% to a batch spanning 100 ms. Run a fresh batch at that count.
            while exercise(case, 'calibrate', count) < 100_000_000 and timed:
                count *= 2
            exercise(case, 'steady', count)
    finally:
        try:
            send('-1 0 0')
            proc.stdin.close()
        except BrokenPipeError:
            pass
        trailer = proc.stdout.read()
        _, status, usage = os.wait4(proc.pid, 0)
        proc.returncode = os.waitstatus_to_exitcode(status)
    assert proc.returncode == 0, (engine, rotation, proc.returncode, trailer)
    emit('finish', peak_rss_kib=usage.ru_maxrss, minor_faults=usage.ru_minflt,
         major_faults=usage.ru_majflt, process_cpu_us=round(1e6*(usage.ru_utime+usage.ru_stime)) if timed else 0)

modes = engines if timed else [trial]
for rotation in range(len(modes)):
    for order, engine in enumerate(modes[rotation:]+modes[:rotation]):
        with TemporaryDirectory() as directory:
            run(engine, rotation, order, Path(directory))
