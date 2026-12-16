"""Same Linux CPU and Lisp source, isolated build and consuming processes.

Run the correctness probe from the ticket Gate suite. Only bench/timed
supplies timing arguments. Every invocation rechecks its exact integer.
"""
from contextlib import contextmanager
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
import hashlib
import json
import math
import os
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
SOURCE = HERE / '47-input.lisp'
DIGEST = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
PROBE = len(sys.argv) == 1
COMMIT, LABEL, POLICY = ('probe', 'probe', 'two') if PROBE else sys.argv[1:]
PILOT = LABEL.endswith('-pilot')
WIDTH = 1 << 8
FIELDS = 'checksum cpu_us allocated_bytes gc_count gc_cpu_us used_bytes instructions hits misses bytecodes compile_cpu_us'.split()
NAMES = 'sum integer closure list vector hash transfer format uniform alternating eql combination new'.split()


def expected(name, count):
    total = sum(range(count))
    return {
        'sum': total,
        'integer': sum(((1 << 100) + i) % 257 for i in range(count)),
        'closure': sum(i * (i + 1) // 2 for i in range(count)),
        'list': total, 'vector': 255 * count - total, 'hash': total,
        'transfer': sum(-i if i % 2 else i for i in range(count)),
        'format': sum(len(str(i)) for i in range(count)),
        'uniform': 3 * count,
        'alternating': 3 * count + 3 * (count // 2),
        'eql': 3 * count + 4 * (count // 2),
        'combination': 8 * count,
        'new': total,
    }[name]


def now():
    return 0 if PROBE else time.perf_counter_ns()


def report(meta, **row):
    if not PROBE:
        print(json.dumps({**meta, **row}), flush=True)


@contextmanager
def worker(engine, role, path, round_id):
    args = [str(SOURCE), str(path), POLICY, 'probe' if PROBE else 'time']
    cmd = (['sbcl', '--noinform', '--no-userinit', '--no-sysinit', '--disable-debugger',
            '--script', str(HERE / '47-sbcl.lisp')] if engine == 'sbcl' else
           ['node', '--conditions=ctk-source', str(HERE / '47-ctk.mjs')]) + args
    begin = now()
    child = subprocess.Popen(cmd, cwd=path.parent, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    try:
        ready = child.stdout.readline().split()
        started = now()
        assert len(ready) == 2 and ready[0] == 'READY', (cmd, ready)
        meta = dict(engine=engine, version=ready[1], role=role, round=round_id,
                    source=DIGEST, commit=COMMIT, label=LABEL,
                    policy=POLICY if engine == 'ctk' else 'sbcl-default')
        report(meta, phase='startup', wall_us=(started - begin) / 1000)

        def send(op, n=0, count=0):
            line = f'{op} {n} {count}\n'
            start = now()
            child.stdin.write(line)
            child.stdin.flush()
            packet = child.stdout.readline()
            elapsed = now() - start
            fields = packet.split()
            assert len(fields) == len(FIELDS) + 1 and fields[0] == op, (engine, op, packet)
            row = dict(zip(FIELDS, map(int, fields[1:])))
            if op.endswith('-KERNEL'):
                name = op[:-7].lower()
                value = expected(name, n) * count
                assert row['checksum'] == value, (engine, name, n, count, row['checksum'], value)
            return dict(row, wall_us=elapsed / 1000, n=n, count=count)

        yield meta, send
    finally:
        child.stdin.close()
        extra = child.stdout.read()
        child.stdout.close()
        _, status, usage = os.wait4(child.pid, 0)
        child.returncode = os.waitstatus_to_exitcode(status)
        if sys.exc_info()[0] is None:
            assert child.returncode == 0 and not extra.strip(), (engine, extra, child.returncode)
            report(meta, phase='process', rss_kib=usage.ru_maxrss, user_s=usage.ru_utime,
                   system_s=usage.ru_stime, minor_faults=usage.ru_minflt, major_faults=usage.ru_majflt,
                   voluntary_switches=usage.ru_nvcsw, involuntary_switches=usage.ru_nivcsw)


def run(engine, folder, r):
    path = folder / ('program.fasl' if engine == 'sbcl' else 'program.v8')
    with worker(engine, 'compiler', path, r) as (meta, send):
        report(meta, phase='compile', **send('BUILD'))
        report(meta, phase='built', artifact_bytes=path.stat().st_size, **send('COLLECT'))
    with worker(engine, 'program', path, r) as (meta, send):
        report(meta, phase='load', **send('LOAD'))
        report(meta, phase='first', name='uniform', **send('UNIFORM-KERNEL', 1, 1))
        report(meta, phase='loaded', **send('COLLECT'))
        pings = [send('PING')['wall_us'] for _ in range(3)]
        report(meta, phase='ping', wall_us=median(pings))
        cases = NAMES if r % 2 == 0 else reversed(NAMES)
        for name in cases:
            op = name.upper() + '-KERNEL'
            warm = send(op, WIDTH, 1)
            if PROBE:
                print('CHECK', engine, name, warm['checksum'], flush=True)
                continue
            # Bound a typical round-trip contribution to about 1 percent.
            # A 1 ms clock quantum also contributes at most 1 percent.
            goal = max(1000, median(pings)) * 100
            reps = 1
            while warm['wall_us'] < goal:
                reps *= 2
                warm = send(op, WIDTH, reps)
            send('COLLECT')
            report(meta, phase='steady', name=name, **send(op, WIDTH, reps))
        report(meta, phase='retained', **send('COLLECT'))
    # Isolate repeated compilation and redefinition from the resident size
    # and instruction cache of the first two processes.
    with worker(engine, 'repeat', path, r) as (meta, send):
        send('BUILD')
        send('LOAD')
        send('UNIFORM-KERNEL', WIDTH, 1)
        send('COLLECT')
        report(meta, phase='rebuild', **send('BUILD'))
        report(meta, phase='reload', **send('LOAD'))
        report(meta, phase='reloaded', **send('UNIFORM-KERNEL', WIDTH, 1))


pairs = [['sbcl', 'ctk'], ['ctk', 'sbcl']]
for index, engines in enumerate(pairs[:1] if PROBE or PILOT else pairs * 2):
    for engine in engines:
        with TemporaryDirectory(prefix='ctk-compare-') as folder:
            run(engine, Path(folder), index)
