"""Balanced four-way comparison. Only a timed Gate worker supplies 'measure'."""
from hashlib import sha256
import json
import subprocess
import sys
from sources import digest, here, root, staged

fixture = root/'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-input.lisp'
workload = sha256(fixture.read_bytes()).hexdigest()
drivers = [*here.glob('*'), root/'tools/uu/timed.sh', root/'tools/uu/calib.c']
driver = digest({p.relative_to(root).as_posix(): p.read_bytes() for p in drivers if p.is_file()})
variants = {'A': ('before', 'unlimited'), 'B': ('before', 'bounded'),
            'C': ('candidate', 'unlimited'), 'D': ('candidate', 'bounded')}
orders = ['ABDC', 'BCAD', 'CDBA', 'DACB']
assert all(set(column) == set(variants) for column in zip(*orders))
assert len({pair for row in orders for pair in zip(row, row[1:])}) == len(variants) * (len(variants) - 1)
action, arg1, arg2 = sys.argv[1:]
label, revision = ('probe', None) if action == 'probe' else (arg1, arg2)


def run(variant, backend, mode, counts, block=None, position=None):
    version, budget = variants[variant]
    with staged(version, 'worker.mjs') as (workspace, facts):
        fingerprint = sha256('|'.join([driver, workload, facts['sha256'], budget, backend]).encode()).hexdigest()
        invocation = ['node', '--conditions=ctk-source', '--stack-size=4000', 'worker.mjs', fixture,
                      version, budget, backend, mode, json.dumps(counts)]
        output = subprocess.check_output(invocation, cwd=workspace, text=True)
        rows = [json.loads(line) for line in output.splitlines()]
        last = {}
        for row in rows:
            assert (row['version'], row['budget'], row['backend']) == (version, budget, backend)
            assert ('wallMs' in row and 'cpuUs' in row) == (mode != 'probe')
            if row['name'] in last:
                assert last[row['name']] <= row['repetitions']
            last[row['name']] = row['repetitions']
            print(json.dumps(dict(label=label, gateRevision=revision, source=facts, fixture=workload,
                                  driver=driver, fingerprint=fingerprint,
                                  block=block, position=position, variant=variant, **row)), flush=True)
        assert set(last) == {'SUM-KERNEL', 'LIST-KERNEL'} | ({'CONS'} if backend == 'vm' else set())
        return last


if action == 'probe':
    run(arg1, arg2, 'probe', {})
else:
    assert action == 'measure'
    for backend in ['vm', 'native']:
        pilots = [run(v, backend, 'pilot', {}) for v in variants]
        counts = {name: max(row[name] for row in pilots) for name in pilots[0]}
        for block, order in enumerate(orders):
            for position, variant in enumerate(order):
                run(variant, backend, 'measure', counts, block, position)
