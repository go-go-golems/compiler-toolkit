"""Single-client event-report service trial. Gate supplies the CL-017 pins."""
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter_ns

here = Path(__file__).resolve().parent
producer = here.parents[1]/'CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.mjs'
events = runpy.run_path(str(producer.with_suffix('.py')))
answer = (events['report'](1)+'\n').encode('ascii')
engines = ('vm', 'entry', 'group', 'sbcl')
sbcl = '2.1.11.debian'  # uu probe r11045
asdf = '3.3.7.3'


def schedule(trial, subset):
    for i in range(4 if trial == 'measure' else 1):
        for pos, offset in enumerate([0, 1, 3, 2]):
            engine = engines[(i+offset) % 4]
            if subset == 'all' or (subset == 'sbcl') == (engine == 'sbcl'):
                yield i, pos, engine


def blocks(position):
    return ('REPORT', 'PING') if position % 2 else ('PING', 'REPORT')


def count(trial):
    # Two repeat checks, or ten values beyond empirical p99 per worker.
    return 1000 if trial == 'measure' else 2


def verify(row):
    engine, ready = row['engine'], row['ready']
    assert row['source'] == events['sample'] and row['inputs'] == events['inputs']
    assert [b['command'] for b in row['blocks']] == list(blocks(row['position']))
    if engine == 'sbcl':
        assert ready == dict(version=sbcl, asdf=asdf), ready
        assert row['image'] is None
    else:
        assert len(row['image']) == 64
        assert (ready['installed'] > 0) == (engine == 'group'), ready
        if engine == 'group':
            assert all(f.startswith('/event-report/') for f in ready['groups'])
            assert ready['installed'] == len(ready['groups']) < ready['selected'], ready
        closed = row['closed']
        assert closed['released'] == closed['linked'] and closed['liveBytes'] == 0
    verify_blocks(row, answer)


def verify_blocks(row, expected):
    timed = row['trial'] == 'measure'
    engine = row['engine']
    for block in row['blocks']:
        n = count(row['trial'])
        assert block['verified'] == n and block['reply_sha256'] == sha256(expected*n).hexdigest()
        if timed:
            ns = block['latency_ns']
            assert len(ns) == n and min(ns) > 0 and sum(ns) <= block['elapsed_ns']
        else:
            assert 'latency_ns' not in block and 'elapsed_ns' not in block
        before, after = block['before'], block['after']
        marks = after['marks']
        assert marks == sorted(set(marks)) and all(0 <= i < n for i in marks)
        assert after['heap']['collections'] - before['heap']['collections'] >= len(marks)
        if engine != 'sbcl':
            pre, post = before['native'], after['native']
            active = block['command'] == 'REPORT' and engine != 'vm'
            assert (post['invocations'] > pre['invocations']) == active
            assert (post['linked'] > 0) == (engine != 'vm')
            assert pre['linked'] == post['linked']
            assert (after['heap']['allocations'] > before['heap']['allocations']) == (block['command'] == 'REPORT')


def command_lines(p, engine, trial, position, expected=answer, launched=None):
    def read(prefix):
        line = p.stdout.readline()
        assert line.startswith(prefix), (engine, prefix, line)
        return line[len(prefix):]

    def send(line):
        p.stdin.write(line)
        p.stdin.flush()

    def snapshot():
        send(b'STATS\n')
        line = read(b'STATS ')
        if engine != 'sbcl':
            return json.loads(line)
        gc, allocated, dynamic, stack, cpu, gc_cpu, *marks = map(int, line.split())
        return dict(heap=dict(collections=gc, bytes_consed=allocated, dynamic_bytes=dynamic),
                    stack_bytes=stack, cpu_us=cpu, gc_cpu_us=gc_cpu, marks=marks)

    line = read(b'READY ')
    timing = {} if launched is None else {'launch_to_ready_ns': perf_counter_ns() - launched}
    if engine == 'sbcl':
        version, release = line.decode().split()
        ready = dict(version=version, asdf=release)
        assert version == sbcl and release == asdf, ready
    else:
        ready = json.loads(line)
    for op in (b'PING\n', b'REPORT\n'):
        send(op)
        assert p.stdout.readline() == expected, (engine, op)
    result = []
    timed = trial == 'measure'
    for name in blocks(position):
        op, digest, samples = (name+'\n').encode(), sha256(), []
        n = count(trial)
        before = snapshot()
        if timed:
            start = perf_counter_ns()
        for i in range(n):
            if timed:
                sent = perf_counter_ns()
            send(op)
            line = p.stdout.readline()
            if timed:
                samples.append(perf_counter_ns()-sent)
            assert line == expected, (engine, i, line)
            digest.update(line)
        elapsed = perf_counter_ns()-start if timed else None
        block = dict(command=name, before=before, after=snapshot(), verified=n, reply_sha256=digest.hexdigest())
        if timed:
            block.update(elapsed_ns=elapsed, latency_ns=samples)
        result.append(block)
    send(b'END\n')
    return dict(ready=ready, blocks=result, closed=json.loads(read(b'END ')), **timing)


def consumer(root, engine, trial, position, worker=here/'50-ctk.mjs', arguments=(), expected=answer):
    if engine == 'sbcl':
        if trial == 'measure':
            (root/'measure').touch()
        cmd = ['sbcl','--noinform','--no-sysinit','--no-userinit','--disable-debugger','--script',str(here/'50-sbcl.lisp')]
    else:
        cmd = ['node','--conditions=ctk-source','--stack-size=4000',str(worker),engine,trial,*arguments]
    launched = perf_counter_ns() if trial == 'measure' else None
    with subprocess.Popen(cmd, cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
        packet = command_lines(p, engine, trial, position, expected, launched)
        p.stdin.close()
        assert p.stdout.read() == b''
        _, status, usage = os.wait4(p.pid, 0)
        p.returncode = os.waitstatus_to_exitcode(status)
        assert p.returncode == 0, (engine, p.returncode)
        lifetime = dict(peak_rss_kib=usage.ru_maxrss, minor_faults=usage.ru_minflt, major_faults=usage.ru_majflt)
        if trial == 'measure':
            lifetime.update(cpu_us=round(1e6*(usage.ru_utime+usage.ru_stime)))
        return dict(lifetime=lifetime, **packet)


def emit(row):
    print(json.dumps(row, separators=(',',':')), flush=True)


def run(pinned, trial, subset, label='check', commit='working-tree'):
    assert trial in ('check', 'measure') and subset in ('all', 'ctk', 'sbcl')
    assert trial == 'check' or subset == 'all'
    with TemporaryDirectory(prefix='ctk-perf-service-') as tmp:
        image, reference = Path(tmp)/'ctk', Path(tmp)/'sbcl'
        if subset != 'sbcl':
            events['prepare'](image, pinned)
            # Deliberately exclude startup clocks from this experiment.
            build = events['observe'](image, 'build', -1, 0, 'check', label, commit, producer)
            events['verify_row'](build)
            emit(build)
        if subset != 'ctk':
            events['prepare'](reference, pinned)
            reply = subprocess.check_output(['node',str(here/'50-reference.mjs'),str(reference)])
            assert reply == b'REPORT '+answer, reply
        for rotation, position, engine in schedule(trial, subset):
            with TemporaryDirectory(dir=tmp) as private:
                root = Path(private)/'system'
                sha = None if engine == 'sbcl' else build['image']
                shutil.copytree(reference if engine == 'sbcl' else image, root)

                def check_copy():
                    if sha:
                        assert sha256((root/'app.core').read_bytes()).hexdigest() == sha
                    for name, digest in events['inputs'].items():
                        if name != 'pins':
                            assert sha256((root/'event-report'/name).read_bytes()).hexdigest() == digest

                check_copy()
                packet = consumer(root, engine, trial, position)
                check_copy()
                row = dict(label=label, commit=commit, trial=trial, rotation=rotation, position=position, engine=engine,
                           source=events['sample'], inputs=events['inputs'], image=sha, **packet)
                verify(row)
                emit(row)


if __name__ == '__main__':
    run(Path(sys.argv[1]), *sys.argv[2:])
