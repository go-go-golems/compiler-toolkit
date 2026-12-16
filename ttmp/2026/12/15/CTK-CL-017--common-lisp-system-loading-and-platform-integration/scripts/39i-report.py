"""Validate uu's entire rotation and produce the reproducible foreign-call table."""
import json
from pathlib import Path
from statistics import median
from sys import argv

data = Path(argv[1])
state = data.with_suffix('.state.txt').read_text()
records = [json.loads(line) for line in data.read_text().splitlines()]
engines = ['vm', 'native', 'sbcl']
keys = 'rows nested commits aborts nulls empties characters octets digest'.split()
expected = {
    'short': [1, 0, 0, 0, 0, 0, 0, 0, 42],
    'transaction': [258, 1, 1, 1, 1, 1, 1016, 2286, 32640],
}
commit, = {r['commit'] for r in records}
assert {r['label'] for r in records} == {data.stem}
assert {r['engine'] for r in records} == set(engines)
phases = ('first', 'second', 'audit', 'calibrate', 'steady')
for r in records:
    if r['phase'] in ('bind', 'load', 'finish'):
        assert 'case' not in r
    else:
        assert r['phase'] in phases and r['case'] in expected
    assert engines[(r['order'] + r['rotation']) % len(engines)] == r['engine']
assert 'exit 0' in state, state
versions = {}

def select(engine, phase, case=None):
    rows = [r for r in records if r['engine'] == engine and r['phase'] == phase and r.get('case') == case]
    if phase != 'calibrate':
        assert sorted(r['rotation'] for r in rows) == list(range(len(engines))), (engine, phase, case)
        assert sorted(r['order'] for r in rows) == list(range(len(engines))), (engine, phase, case)
    return rows

for engine in engines:
    versions[engine], = {r['version'] for r in records if r['engine'] == engine}
    for case, totals in expected.items():
        for phase in phases:
            for r in select(engine, phase, case):
                if phase in ('first', 'second', 'audit'):
                    assert r['reps'] == 1
                assert [r[k] for k in keys] == [n*r['reps'] for n in totals], r
                peak = 1 if case == 'short' else 2
                audit = [[1, 0, 0], [1, peak, peak], [1, 0, 0], [0, 0, 0]]
                assert r['samples'] == (audit if phase == 'audit' else []), r
                assert r['wall_us'] > 0 and r['cpu_us'] >= 0
                if engine == 'native':
                    assert r['native_invocations'] > 0, r
        for r in select(engine, 'steady', case):
            previous = [a for a in select(engine, 'calibrate', case) if a['rotation'] == r['rotation']]
            assert [p['reps'] for p in previous] == [2**i for i in range(len(previous))]
            assert r['reps'] == previous[-1]['reps'] and previous[-1]['wall_us'] >= 100000

def series(engine, phase, case, value):
    return [value(r) for r in select(engine, phase, case)]

def describe(values):
    return f'{median(values):,.2f} [{min(values):,.2f}–{max(values):,.2f}]'

def table_header(*names):
    print('| ' + ' | '.join(names) + ' |')
    print('|' + '---|'*len(names))

def row(*fields):
    print('| ' + ' | '.join(map(str, fields)) + ' |')

print('# SQLite foreign calls on uu')
print(f'\nGate request `{data.stem}` measured `{commit}`. The raw file contains {len(records)} packets.')
print('Read the [method and scope](39i-method.md), [raw JSONL](cl17-foreign.jsonl) and [host state](cl17-foreign.state.txt) for reproduction.')
print('Each cell gives the median [minimum–maximum] of one complete three-position rotation, unless marked otherwise.')
print('Elapsed time includes one pipe exchange per request. CPU time in the execution table covers work inside the worker.')
print('SQLite comes from the 3.54.1 amalgamation, built with `-O2` and the same in-memory C connection policy in each process.')
print('\n## Process and source loading\n')
table_header('Engine', 'Host runtime', 'Build shared object, start and bind (s)', 'Load Lisp (ms)', 'Load CPU (ms)', 'Peak RSS (MiB)')
for engine in engines:
    def setup(phase, key, scale):
        return describe(series(engine, phase, None, lambda r: r[key]/scale))
    row(engine, versions[engine], setup('bind','wall_us',1e6), setup('load','wall_us',1e3),
        setup('load','cpu_us',1e3), setup('finish','peak_rss_kib',1024))
print('\nThe first phase includes a fresh C compilation. Worker peak RSS includes both scenarios and all calibration batches.')
print('Host runtime versions identify Node for the two CTK modes and SBCL for the independent reference.')

def per(key):
    return lambda r: r[key]/r['reps']

for case in expected:
    print(f'\n## {case.capitalize()} workload\n')
    table_header('Engine', 'First (µs)', 'Second (µs)', 'Steady wall (µs/op)', 'Steady CPU (µs/op)', 'Callbacks/s', 'Wall / SBCL')
    ref = median(series('sbcl', 'steady', case, per('wall_us')))
    for engine in engines:
        def get(phase, value=per('wall_us')):
            return series(engine, phase, case, value)
        steady = get('steady')
        rate = get('steady', lambda r: 1e6*r['rows']/r['wall_us'])
        row(engine, describe(get('first')), describe(get('second')), describe(steady),
            describe(get('steady', per('cpu_us'))), describe(rate), f'{median(steady)/ref:.2f}×')
    print('\nSteady batches in rotation order, followed by medians per operation. The final column gives collections per batch.\n')
    table_header('Engine', 'Batch counts', 'Batch wall (ms)', 'Lisp allocations', 'SBCL bytes consed', 'VM instructions', 'Native invocations', 'Collections')
    for engine in engines:
        rows = select(engine, 'steady', case)
        def field(key):
            return f"{median(per(key)(r) for r in rows):,.2f}" if key in rows[0] else '—'
        def ordered(key):
            return ', '.join(str(r[key]) for r in rows) if key in rows[0] else '—'
        elapsed = describe([r['wall_us']/1000 for r in rows])
        row(engine, ordered('reps'), elapsed, field('allocations'), field('bytes_consed'),
            field('instructions'), field('native_invocations'), ordered('collections'))

print('\n## Verification\n')
print('All nine workers matched the expected answer at every batch size. The short operation opens, queries and closes once, checking the SQLite version and the value 42.')
print('The transaction operation commits 256 IDs, aborts a second statement batch after one nested query, rolls back and scans the surviving rows.')
print('It delivers 258 rows including the sentinel and nested aggregate, one NULL and one empty label. The other 254 labels occupy 1,016 characters and 2,286 UTF-8 bytes. The surviving IDs sum to 32,640.')
print('The audit sampled open handles, active calls and retained visitors at four points. It recorded `[1,0,0]` after open, `[1,1,1]` in the short callback or `[1,2,2]` in the nested callback, `[1,0,0]` after execution and `[0,0,0]` after close.')
print('CTK reads the host counters and excludes the observer itself. SBCL dynamically binds one visitor per synchronous call and checks that it becomes unbound on return.')
print('The timing uses ordinary allocation and collection. The separate `38-sqlite.mjs` stress test forces collection inside nested callbacks.')
print('\n## Host record\n')
print('```text\n'+state.strip()+'\n```')
