"""Exercise the PERF-07 controls plus real linked and captured calls."""
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
previous = here.parents[1] / 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
base = runpy.run_path(str(previous/'24-boundary.py'))
program = here / '05-returns.lisp'
engines, depths, answer = (base[k] for k in ('engines','depths','answer'))
services = {**base['services'], 'peer':1, 'dynamic':1, 'expose':0}
cases = [(name, n) for n in depths for name in services]


def verify(engine, name, n, row, *, projects_global=True):
    count = row['count']
    assert row['checksum'] == answer(name,n)*count
    if engine == 'sbcl':
        return
    assert row['allocated_bytes'] == (24 if name == 'allocate' else 0)*count, (engine,name,n,row)
    t = row['counters']
    if engine != 'stack':
        assert t['stackRuns'] == t['stackCalls'] == 0
        assert bool(t['invocations']) == (engine != 'vm')
        return
    dynamic = int(name == 'dynamic')
    # The initial PERF-10 artifact exited at the global lookup. With
    # dynamic projection, the wrapper also enters an independent callee.
    peer = int(name in ('peer','dynamic')) + dynamic * projects_global
    expose = int(name == 'expose')
    scans = t['stackScans']
    assert scans == row['gc_count'] and (not scans or name == 'allocate'), (name,n,row)
    assert t['stackFull'] == t['stackFaults'] == 0
    assert t['stackCalls'] == (n + peer)*count, (name,n,row)
    assert t['stackPeers'] == peer*count and t['stackRedirects'] == dynamic*count, (name,n,row)
    assert t['stackServices'] == services[name]*count - scans, (name,n,row)
    assert t['stackResumes'] == (services[name] + peer)*count - 2*scans, (name,n,row)
    assert t['stackPublished'] == t['stackRuns'] + n*(scans + count*expose), (name,n,row)
    assert row['requests'].get('call',0) == (dynamic*(not projects_global) + expose)*count + scans, (name,n,row)
    if not dynamic or projects_global:
        assert t['stackRuns'] == count
        expected = (1 + services[name] + 2*peer + (n+1)*expose)*count + n*scans
        assert t['invocations'] == expected, (name,n,row)


if __name__ == '__main__':
    checking = sys.argv[1:] in (['check'],['reference'])
    if checking:
        workers = engines[:3] if sys.argv.pop() == 'check' else ['sbcl']
    study = runpy.run_path(str(here.parents[1] /
        'CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py'))
    workload = (program,cases,answer)
    if checking:
        assert study['check']
        with TemporaryDirectory(prefix='cl-returns-') as folder:
            artifact = study['build'](workers[0],Path(folder),0,source=program)
            for engine in workers:
                study['execute'](engine,artifact,0,verify,workload)
                print('CHECK',engine,len(cases),'answers and transfers')
    else:
        study['run'](engines,['helper','stack'],verify,workload)
