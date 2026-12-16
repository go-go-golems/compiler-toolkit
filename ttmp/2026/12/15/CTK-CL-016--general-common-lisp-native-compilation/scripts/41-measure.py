"""Paired program and compiler metrics. Full runs only through bench/timed."""
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from statistics import median
import hashlib
import json
import os
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
SOURCE = HERE / '40-program.lisp'
SBCL = HERE.parents[1] / 'CTK-CL-015--common-lisp-object-system-and-generic-dispatch' / 'scripts/47-sbcl.lisp'
CHECK = len(sys.argv) == 1
COMMIT, LABEL = ('probe', 'probe') if CHECK else sys.argv[1:]
PILOT = LABEL.endswith('-pilot')
NAMES = 'numeric counter visitor parser wide escaped bytes defaults'.split()
ENGINES = ['vm', 'general', 'calls', 'combined', 'baseline', 'sbcl']
WIDTH = 1 << 8  # bytes-batch must cover each unsigned byte exactly once.
FIELDS = 'checksum cpu_us allocated_bytes gc_count gc_cpu_us used_bytes instructions hits misses bytecodes compile_cpu_us'.split()


def expected(name, n):
    return sum({
        'numeric': i*i + (n-i)**2, 'counter': 3*(i+1)+1, 'visitor': i+16, 'parser': 46 if i%2 else 51,
        'wide': i, 'escaped': i if i%2 else 0, 'bytes': 255-i, 'defaults': 4*i+3 if i%2 else 3*i+1,
    }[name] for i in range(n))


def now():
    return 0 if CHECK else time.perf_counter_ns()


def emit(meta, phase, **values):
    if not CHECK:
        print(json.dumps(dict(**meta, phase=phase, **values)), flush=True)


@contextmanager
def worker(engine, role, path, order, profile=False, source=SOURCE, oracle=expected):
    mode = 'check' if CHECK else 'profile' if profile else 'time'
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    args = [str(source), str(path), engine, mode]
    cmd = (['sbcl', '--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger',
            '--script', str(SBCL)] if engine == 'sbcl' else
           ['node', '--conditions=ctk-source', str(HERE / '41-ctk.mjs')]) + args
    started = now()
    child = subprocess.Popen(cmd, cwd=path.parent, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    try:
        line = child.stdout.readline().split()
        elapsed = now()-started
        assert len(line) == 2 and line[0] == 'READY', (cmd, line)
        meta = dict(engine=engine, version=line[1], commit=COMMIT, label=LABEL, source=digest,
                    role=role, order=order, mode=mode)
        emit(meta, 'startup', wall_us=elapsed/1000)

        def send(op, n=0, count=0):
            command = f'{op} {n} {count}\n'
            start = now()
            child.stdin.write(command)
            child.stdin.flush()
            text = child.stdout.readline()
            elapsed = now()-start
            if engine == 'sbcl':
                tokens = text.split()
                assert len(tokens) == len(FIELDS)+1 and tokens[0] == op, (op, text)
                values = dict(zip(FIELDS, map(int, tokens[1:])))
            else:
                values = json.loads(text)
                assert values.pop('op') == op
            if op.endswith('-BATCH'):
                value = oracle(op[:-6].lower(), n) * count
                assert values['checksum'] == value, (engine, op, n, count, values['checksum'], value)
                if engine == 'vm':
                    assert not values['counters']['entries']
                elif engine != 'sbcl':
                    assert values['counters']['entries'] >= count
            return dict(**values, wall_us=elapsed/1000, n=n, count=count)
        yield meta, send
    finally:
        child.stdin.close()
        extra = child.stdout.read()
        child.stdout.close()
        _, status, usage = os.wait4(child.pid, 0)
        child.returncode = os.waitstatus_to_exitcode(status)
        if not sys.exc_info()[0]:
            assert child.returncode == 0 and not extra.strip(), (cmd, extra, child.returncode)
            emit(meta, 'process', rss_kib=usage.ru_maxrss, minor_faults=usage.ru_minflt,
                 major_faults=usage.ru_majflt, user_s=usage.ru_utime, system_s=usage.ru_stime,
                 voluntary_switches=usage.ru_nvcsw, involuntary_switches=usage.ru_nivcsw)


def build(engine, folder, r, profile=False, source=SOURCE):
    path = folder / ('program.fasl' if engine == 'sbcl' else 'program.ctk')
    with worker(engine, 'compiler', path, r, profile, source) as (meta, send):
        compiled = send('BUILD')
        emit(meta, 'build', artifact_bytes=path.stat().st_size, **compiled)
        emit(meta, 'built', **send('COLLECT'))
    return path


def calibrated(send, op, n, ping, warm):
    # Mirror CL-015: less than 1% contribution from the larger of a
    # 1 ms timer quantum or a typical command round trip.
    goal = max(1000, ping)*100
    count = 1
    while warm['wall_us'] < goal:
        count *= 2
        warm = send(op, n, count)
    send('COLLECT')
    return send(op, n, count)


def execute(engine, path, r, profile=False):
    with worker(engine, 'program', path, r, profile) as (meta, send):
        loaded = send('LOAD')
        emit(meta, 'load', **loaded)
        emit(meta, 'first', **send('NUMERIC-BATCH', 1, 1))
        if profile:
            return
        emit(meta, 'loaded', **send('COLLECT'))
        # An odd number gives an observed median. Three is the smallest
        # sample for which a single exceptional round trip is not decisive.
        ping = median(send('PING')['wall_us'] for _ in range(3))
        emit(meta, 'ping', wall_us=ping)
        for name in (NAMES if r%2 == 0 else reversed(NAMES)):
            op = name.upper() + '-BATCH'
            warm = send(op, WIDTH, 1)
            if CHECK:
                print('CHECK', engine, name, warm['checksum'], flush=True)
                continue
            emit(meta, 'steady', name=name, **calibrated(send, op, WIDTH, ping, warm))
        emit(meta, 'retained', **send('COLLECT'))


if __name__ == '__main__':
    # Rotate each of the six program engines into each execution position once.
    # Alternate build order. All CTK workers consume the same private artifact.
    for r in range(1 if CHECK or PILOT else len(ENGINES)):
        with TemporaryDirectory(prefix='ctk-cl16-') as tmp:
            folder = Path(tmp)
            paths = {e: build(e, folder, r) for e in (['vm','sbcl'] if r%2 == 0 else ['sbcl','vm'])}
            for engine in ENGINES[r:] + ENGINES[:r]:
                execute(engine, paths['sbcl' if engine == 'sbcl' else 'vm'], r)
    if not CHECK:
        with TemporaryDirectory(prefix='ctk-cl16-profile-') as tmp:
            path = build('vm', Path(tmp), 0, True)
            for engine in ['baseline', 'combined']:
                execute(engine, path, 0, True)
