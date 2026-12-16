"""Balanced four-way comparison. Only a timed Gate worker supplies 'measure'."""
from hashlib import sha256
import json
import subprocess
import sys
from sources import staged, verified_inputs

action, arg1, arg2, pin, backends = sys.argv[1:]
fixture, driver = verified_inputs(pin)
workload = sha256(fixture.read_bytes()).hexdigest()
variants = {'A': ('before', 'unlimited'), 'B': ('before', 'bounded'),
            'C': ('candidate', 'unlimited'), 'D': ('candidate', 'bounded')}
orders = ['ABDC', 'BCAD', 'CDBA', 'DACB']
assert all(set(column) == set(variants) for column in zip(*orders))
assert len({pair for row in orders for pair in zip(row, row[1:])}) == len(variants) * (len(variants) - 1)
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
        expected = set() if backend == 'host' else {'SUM-KERNEL', 'LIST-KERNEL'}
        if backend != 'native':
            expected.add('CONS')
        assert set(last) == expected
        return last


if action == 'probe':
    run(arg1, arg2, 'probe', {})
else:
    assert action == 'measure'
    for backend in backends.split(','):
        if backend == 'host':
            # Fastest repeated batch took 1.8417 us per primitive call.
            # First doubling that predicts at least a second per batch.
            counts = {'CONS': 4096}
        else:
            pilots = [run(v, backend, 'pilot', {}) for v in variants]
            counts = {name: max(row[name] for row in pilots) for name in pilots[0]}
        for block, order in enumerate(orders):
            for position, variant in enumerate(order):
                run(variant, backend, 'measure', counts, block, position)
