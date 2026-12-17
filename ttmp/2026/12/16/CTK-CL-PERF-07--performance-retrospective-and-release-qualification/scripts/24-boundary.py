"""Same recursive sum, four leaf expressions. Only Gate timing enables clocks."""
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
program = here / '24-boundary.lisp'
engines = ['vm', 'helper', 'stack', 'sbcl']
services = {'descend': 0, 'inspect': 1, 'fetch': 2, 'allocate': 2}
depths = (0, 1, 16, 64)
cases = [(name, n) for n in depths for name in services]


def answer(name, n):
    return sum(range(n+1))


def verify(engine, name, n, row):
    count = row['count']
    assert row['checksum'] == n * (n+1) // 2 * count
    if engine == 'sbcl':
        return
    assert row['allocated_bytes'] == (24 if name == 'allocate' else 0) * count, (name, n, row)
    t = row['counters']
    if engine != 'stack':
        assert t['stackRuns'] == t['stackCalls'] == 0
        assert bool(t['invocations']) == (engine != 'vm')
        return
    service = services[name]
    assert row['requests'].get('call', 0) == count * service, (name, n, row)
    assert t['stackCalls'] == n * count and t['stackFull'] == 0, (name, n, row)
    assert t['stackRuns'] == count
    frames = n+1 if service else 1
    assert t['stackPublished'] == count * frames, (name, n, row)
    assert t['invocations'] == count * (frames + service), (name, n, row)


if __name__ == '__main__':
    # CL-016 enables clocks when given a timing label and Git revision.
    checking = sys.argv[1:] in (['check'], ['reference'])
    if checking:
        workers = engines[:3] if sys.argv.pop() == 'check' else ['sbcl']
    study = runpy.run_path(str(here.parents[1] /
        'CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py'))
    workload = (program, cases, answer)
    if checking:
        assert study['check']
        with TemporaryDirectory(prefix='cl-boundary-') as folder:
            artifact = study['build'](workers[0], Path(folder), 0, source=program)
            for engine in workers:
                study['execute'](engine, artifact, 0, verify, workload)
                print('CHECK', engine, len(cases), 'answers and transfers')
    else:
        study['run'](engines, ['helper', 'stack'], verify, workload)
