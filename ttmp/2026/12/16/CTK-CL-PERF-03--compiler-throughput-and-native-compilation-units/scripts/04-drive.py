"""One fresh process per policy and order position. No timing without Gate."""
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

ticket = Path(__file__).resolve().parents[1]
fixture = Path('ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp')
policies = ['vm', 'separate', 'group', 'entry', 'lean']
worker = ticket/'scripts/04-worker.mjs'


def checksum(path):
    return sha256(path.read_bytes()).hexdigest()


def check(row):
    if row['choice'] == 'build':
        assert row['portable'] > 0
        return
    n = 256
    total = sum(x*x + (n-x)**2 for x in range(n))
    triangle = sum(range(n))
    assert row['results'] == dict(first=total, NUMERIC=total, TRIANGULAR=triangle,
        SIMPLEX=sum(sum(range(i)) for i in range(n)), RASTER=sum(x+n*(3*x//5) for x in range(n)),
        PROMOTE=n, STORE=triangle, vm=42, batch=row['repeats']*2*total, edited=21, old=5, after=n), row
    samples = row['samples']
    choice = row['choice']
    expected = {'vm':0, 'separate':8, 'group':1, 'entry':0, 'lean':1, 'replay':1}
    assert samples['ready']['linked'] == expected[choice], (choice, samples['ready'])
    assert samples['first']['linked'] == (1 if choice == 'entry' else expected[choice])
    assert (samples['called']['invocations'] > 0) == (choice != 'vm')
    if choice in ('group', 'lean', 'replay'):
        assert samples['partial']['liveBytes'] == samples['ready']['bytes'] > 0
    elif choice == 'separate':
        assert 0 < samples['partial']['liveBytes'] < samples['held']['liveBytes'] == samples['ready']['bytes']
    assert samples['replaced']['liveBytes'] == 0
    assert samples['closed']['released'] == samples['closed']['linked']


def run(path, digest, mode, choice, order, position):
    if choice != 'build':
        assert checksum(path) == digest
    start = perf_counter() if mode != 'check' else None
    raw = subprocess.check_output(['node', '--conditions=ctk-source', '--stack-size=4000',
        str(worker), str(fixture), str(path), mode, choice], text=True)
    elapsed = (perf_counter() - start)*1000 if start is not None else None
    row = json.loads(raw)
    assert (row['mode'], row['choice']) == (mode, choice)
    check(row)
    actual = checksum(path)
    assert choice == 'build' or digest == actual
    row.update(source=checksum(fixture), image=actual, imageBytes=path.stat().st_size,
               order=order, position=position, processMs=elapsed)
    if mode != 'check':
        row.update(label=sys.argv[1], revision=sys.argv[2])
        print(json.dumps(row, separators=(',',':')),flush=True)
    else:
        print('checked', row['arch'], choice, row.get('replay', ''), flush=True)
    return actual


if __name__ == '__main__':
    timed = len(sys.argv) == 3
    with TemporaryDirectory(prefix='ctk-install-') as folder:
        path = Path(folder)/'saved.core'
        for order in range(len(policies) if timed else 1):
            mode = 'time' if timed else 'check'
            digest = run(path, None, mode, 'build', order, -1)
            for position, choice in enumerate(policies[order:] + policies[:order]):
                run(path, digest, mode, choice, order, position)
        mode = 'profile' if timed else 'check'
        if timed:
            digest = run(path, None, mode, 'build', -1, -1)
            for pos, choice in enumerate(['separate', 'group', 'lean']):
                run(path, digest, mode, choice, -1, pos)
        run(path, digest, mode, 'replay', -1, len(policies))
