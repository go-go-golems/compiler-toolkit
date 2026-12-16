"""Use the sustained service client with a different VM heap per worker."""
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
baseline = runpy.run_path(str(here/'50-drive.py'))
events = baseline['events']
variants = dict(zip(baseline['engines'], ('js','c','js-large','c-large')))


def schedule(trial, arms=variants):
    for i, pos, engine in baseline['schedule'](trial, 'all'):
        yield i, pos, arms[engine]


def allocated(block):
    a, b = (block[k]['heap'] for k in ('before','after'))
    return b['usedWords']-a['usedWords'] + b['reclaimedWords']-a['reclaimedWords']


def verify(rows, arms=variants):
    build, *workers = rows
    events['verify_row'](build)
    trial = workers[0]['trial']
    assert [(w['rotation'],w['position'],w['variant']) for w in workers] == list(schedule(trial, arms))
    work, state = set(), set()
    for row in workers:
        baseline['verify'](row)
        assert row['trial'] == trial and row['engine'] == 'vm'
        assert all(row[k] == build[k] for k in ('image','inputs','source','label','commit'))
        ready, closed = row['ready'], row['closed']
        name = row['variant']
        native = name.startswith('c')
        timed = trial == 'measure'
        assert ready['version'] == build['version'] and ready['variant'] == name
        assert ready['initialWords'] == (524288 if name.endswith('-large') else 0)
        assert bool(ready['phase']) == timed
        assert closed['result'] == events['report'](1) and closed['offsets'] == events['oracle']()
        assert closed['calls'] > 0 and closed['scans'] == (closed['calls'] if native else 0)
        assert closed['forced']['after'] == closed['live']
        state.add((closed['live']['objects'], closed['live']['usedWords'], closed['state']))
        for b in row['blocks']:
            pre, post = b['before'], b['after']
            assert pre['native']['invocations'] == post['native']['invocations'] == 0
            intervals = post['intervals']
            assert len(intervals) == post['heap']['collections'] - pre['heap']['collections']
            assert post['scans'] - pre['scans'] == (len(intervals) if native else 0)
            assert sorted({c['index'] for c in intervals}) == post['marks']
            for c in intervals:
                assert c['after']['collections'] == c['before']['collections']+1
                if timed:
                    assert 0 < c['duration_ns'] <= b['latency_ns'][c['index']]
                else:
                    assert 'duration_ns' not in c
            if b['command'] == 'REPORT':
                work.add((post['heap']['allocations']-pre['heap']['allocations'], allocated(b),
                          post['instructions']-pre['instructions'], post['calls']-pre['calls']))
            else:
                assert allocated(b) == 0 and not intervals
    assert len(work) == 1, work
    assert len(state) == 1, state


def consumer(root, variant, trial, position, worker):
    # The baseline consumer fixes the executable name, so select the
    # instrumented VM here and retain its command loop and wait4 accounting.
    cmd = ['node','--conditions=ctk-source','--stack-size=4000',str(worker),variant,trial]
    with subprocess.Popen(cmd, cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
        packet = baseline['command_lines'](p, 'vm', trial, position)
        p.stdin.close()
        assert p.stdout.read() == b''
        _, status, usage = os.wait4(p.pid, 0)
        p.returncode = os.waitstatus_to_exitcode(status)
        assert p.returncode == 0, (variant, p.returncode)
        lifetime = dict(peak_rss_kib=usage.ru_maxrss, minor_faults=usage.ru_minflt, major_faults=usage.ru_majflt)
        if trial == 'measure':
            lifetime.update(cpu_us=round(1e6*(usage.ru_utime+usage.ru_stime)))
        return dict(lifetime=lifetime, **packet)


def run(pinned, trial, label='check', commit='working-tree', *, arms=variants, worker=here/'52-ctk.mjs'):
    assert trial in ('check', 'measure')
    with TemporaryDirectory(prefix='ctk-heap-service-') as tmp:
        image = Path(tmp)/'ctk'
        events['prepare'](image, pinned)
        build = events['observe'](image, 'build', -1, 0, 'check', label, commit, baseline['producer'])
        events['verify_row'](build)
        rows = [build]
        baseline['emit'](build)
        for i, pos, variant in schedule(trial, arms):
            with TemporaryDirectory(dir=tmp) as private:
                root = Path(private)/'system'
                shutil.copytree(image, root)

                def check_copy():
                    assert sha256((root/'app.core').read_bytes()).hexdigest() == build['image']
                    for name, digest in events['inputs'].items():
                        if name != 'pins':
                            assert sha256((root/'event-report'/name).read_bytes()).hexdigest() == digest

                check_copy()
                packet = consumer(root, variant, trial, pos, worker)
                check_copy()
                row = dict(label=label, commit=commit, trial=trial, rotation=i, position=pos, engine='vm',
                           variant=variant, source=events['sample'], inputs=events['inputs'], image=build['image'], **packet)
                rows.append(row)
                baseline['emit'](row)
        verify(rows, arms)
        return rows


if __name__ == '__main__':
    run(Path(sys.argv[1]), *sys.argv[2:])
