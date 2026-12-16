"""Exercise verified call progression with CL-022's matched worker protocol."""
from pathlib import Path
import runpy

here = Path(__file__).resolve().parent
program = here / '07-calls.lisp'
engines = ['vm', 'helper', 'stack', 'sbcl']
# Use the scalar two larger depths. F(13)=233 is the largest Fibonacci leaf
# count within the same 256-item bound. F(14) would require 377 leaves.
cases = [('tree',12), ('descend',16), ('descend',256), ('indirect',16), ('packet',16), ('allocate',16)]


def fib(n):
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a


def answer(name, n):
    return fib(n) if name == 'tree' else sum(range(n+1)) + (n if name == 'packet' else 0)


def verify(engine, name, n, row):
    count = row['count']
    assert row['checksum'] == answer(name,n) * count
    if engine == 'sbcl':
        return
    t = row['counters']
    if engine != 'stack':
        assert t['stackRuns'] == t['stackCalls'] == 0
        assert bool(t['invocations']) == (engine != 'vm')
        return
    pushes = 2*fib(n+1)-2 if name == 'tree' else n + int(name in ('packet','indirect'))
    # Each full segment hands the next call to the machine, which enters
    # that child at the start of a fresh segment.
    assert t['stackCalls'] + t['stackFull'] == count * pushes, (name, t)
    assert t['stackRuns'] == t['stackFull'] + count
    if name == 'allocate':
        assert t['stackPublished'] == (n+1)*count and t['invocations'] > count
    elif not t['stackFull']:
        assert t['stackPublished'] == t['invocations'] == count, (name, t)


if __name__ == '__main__':
    study = runpy.run_path(str(here.parents[1] / 'CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py'))
    study['run'](engines,['helper','stack'],verify,(program,cases,answer))
