"""Use PERF-12's ordinary service client for the hand-lowered control."""
from hashlib import sha256
from itertools import permutations
import json
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
client = runpy.run_path(str(here/'02-drive.py'))
oracle, expected = client['oracle'], client['expected']
node = [*client['base'][:-1], str(here/'60-service.mjs')]
send, expect = client['send'], client['expect']
modules = oracle['input_file'].read_bytes()
input_hash = sha256(modules).hexdigest()
assert input_hash == oracle['fingerprint']
for name, proof in expected.items():
    assert proof['identity'] == oracle['identities'](name)
    assert proof['rows'] == oracle['oracle'](name)
identity = expected['modules']['identity']
sources = {f: sha256((here/f).read_bytes()).hexdigest() for f in
           ('60-region.mjs', '60-service.mjs', '02-drive.py', '02-sbcl.lisp', '02-impact.lisp')}
modes = ('whole', 'query')


def changed(root, mode):
    """Change the live relation and its ordering under the original mapping."""
    path = root/'impact.json'
    n, edges = oracle['graphs']['control']
    alternate = [(2, 4) if (u, v) == (2, 1) else (u, v) for u, v in edges]
    with client['worker'](root, [*node, mode, 'check'], 'check', {}) as (p, _):
        assert json.loads(expect(p, b'READY '))['input'] == input_hash

        def sweep(value):
            send(p, b'SWEEP 0\n')
            assert p.stdout.readline() == (str(value)+'\n').encode()

        sweep(identity['sweep'])
        for kind, pairs, order in [
            ('control', edges, [1, 3, 2, 0]),
            ('reverse', edges[::-1], [1, 0, 2, 3]),
            ('changed', alternate, [1, 3, 0]),
        ]:
            path.write_text(json.dumps(dict(names=list(map(str, range(n))), edges=pairs)))
            send(p, b'RELOAD\n')
            assert int(expect(p, b'LOADED ')) == n
            rows = list(oracle['answers'](n, pairs))
            assert (rows == expected['control']['rows']) == (kind != 'changed')
            for row in rows:
                for op in ('FULL', 'REPORT'):
                    send(p, f"{op} {row['module']}\n".encode())
                    assert p.stdout.readline() == oracle['response'](op, row), (kind, op, row)
                    if row['module'] == 1 and op == 'FULL':
                        send(p, b'QUEUE\n')
                        assert list(map(int, expect(p, b'QUEUE ').split())) == order
            total = sum(r['value'] for r in rows)
            sweep(total)
            print('REPACK', mode, kind, n, total, order, flush=True)
        path.write_bytes(modules)
        send(p, b'RELOAD\n')
        assert int(expect(p, b'LOADED ')) == identity['count']
        sweep(identity['sweep'])
        send(p, b'END\n')
        end = json.loads(expect(p, b'END '))
        assert end['linked'] == end['released'] == 1 and end['liveBytes'] == 0


def verify(row):
    """Check complete coverage and actual transfer counts in live and saved rows."""
    assert row['input'] == input_hash and row['oracle'] == identity and row['sources'] == sources
    n = identity['count']
    for key, op in [('identities', 'FULL'), ('primer', 'REPORT')]:
        assert row[key] == dict(op=op, count=n, sha256=identity[op.lower()])
    modes_in_order = ['SWEEP', 'PING'] if row['position'] % 2 else ['PING', 'SWEEP']
    assert [b['op'] for b in row['blocks']] == modes_in_order
    reference = row['engine'] == 'sbcl'
    ready = row['ready']
    if reference:
        assert ready['version'] == row['build']['version']
        assert row['build']['size'] > 0 and len(row['build']['artifact']) == 64
    else:
        assert row['engine'] in modes and ready['input'] == input_hash
        assert ready['linked'] == 1 and ready['code_bytes'] > 0
        calls = n if row['engine'] == 'query' else 1
        assert row['first']['native']['invocations'] == calls
        cursor = calls + 2*n
    for block in row['blocks']:
        count = block['count']
        assert count == row['repeat']
        assert block['sha256'] == sha256((str(identity['sweep'])+'\n').encode()*count).hexdigest()
        if row['trial'] == 'measure':
            ns = block['latency_ns']
            assert len(ns) == count and min(ns) > 0 and sum(ns) <= block['elapsed_ns']
        if not reference:
            a, z = block['before']['native'], block['after']['native']
            assert a['invocations'] == cursor
            if block['op'] == 'SWEEP':
                cursor += count*calls
            assert z['invocations'] == cursor
            assert a['linked'] == z['linked'] == 1
            assert a['liveBytes'] == z['liveBytes'] == ready['code_bytes']
    if not reference:
        assert row['closed'] == dict(linked=1, released=1, liveBytes=0, invocations=cursor)
    if row['trial'] == 'measure':
        assert row['usage']['lifetime_ns'] > row['first_ns'] > row['ready_ns'] > 0
        if not reference:
            phases = ready['setup_ns']
            assert set(phases) == {'read','hash','parse','convert','lower','optimize','link'}
            assert min(phases.values()) > 0 and sum(phases.values()) < row['ready_ns']


def execute(trial, repeat='1', label='check', commit='worktree'):
    assert trial in ('check', 'measure')
    repeat = int(repeat)
    assert repeat > 0
    with TemporaryDirectory(prefix='perf12-mid-') as tmp:
        root = Path(tmp)
        path = root/'impact.json'
        path.write_bytes(modules)
        orders = [modes]
        if trial == 'measure':
            build = client['prepare'](root, 'modules', True, trial)
            orders = permutations((*modes, 'sbcl'))
        for rotation, order in enumerate(orders):
            for position, mode in enumerate(order):
                if trial == 'check':
                    changed(root, mode)
                ref = mode == 'sbcl'
                product, digest = ((root/'impact.fasl', build['artifact']) if ref else (path, input_hash))
                assert sha256(product.read_bytes()).hexdigest() == digest
                data = client['serve'](root, 'modules', trial, mode, position, repeat, driver=node)
                assert sha256(product.read_bytes()).hexdigest() == digest
                row = dict(trial=trial, label=label, commit=commit, engine=mode, rotation=rotation,
                           position=position, input=input_hash, oracle=identity, sources=sources,
                           repeat=repeat, build=build if ref else None, **data)
                verify(row)
                if trial == 'measure':
                    client['emit'](row)
                else:
                    print('REGION', mode, row['ready'], row['identities'], row['primer'],
                          identity['sweep'], row['closed'], flush=True)


if __name__ == '__main__':
    execute(*sys.argv[1:])
