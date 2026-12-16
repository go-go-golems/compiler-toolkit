"""Read the completed, immutable Gate worker records. No benchmark or simulation."""
from collections import Counter, defaultdict
from itertools import product
from pathlib import Path
import json
import re

evidence = Path(__file__).resolve().parent.parent / 'sources'
rows = defaultdict(list)
for name, jobs in [('34-hardware-raw', 10), ('36-exits-raw', 2)]:
    data = (evidence / (name + '.txt')).read_text()
    assert data.count('its items passed') == jobs
    for kind, body in re.findall(r'^ *\| ([A-Z]+) (\{.*\})$', data, flags=re.MULTILINE):
        rows[kind].append(json.loads(body))

binary = [False, True]
hosts = ['x64', 'arm64']
engines = ['vm', 'native']
triggers = ['arena', 'rest', 'secondary']
modes = ['exact', 'parent', 'restart', 'callback', 'debug', 'decline']
actions = ['SEQUENCE', 'HANDLER-LIMIT', 'BLOCK', 'CLEANUP-LIMIT', 'CATCH']


def profile(r):
    return r['arch'], r['backend'], r['checks'], r['stress']


def report(kind, **values):
    print(kind, json.dumps(values, sort_keys=True))


for kind in ['HISTORICAL', 'LITERAL', 'CONTROL']:
    assert Counter((r['arch'], r['backend'], r['checks']) for r in rows[kind]) == Counter(product(hosts, engines, binary))
for row in rows['HISTORICAL']:
    assert row['declined'] == [':TOP', '2', '1', '(:INSIDE 2)']
    assert row['stops'] == ['STORAGE-CONDITION']
    assert row['next'] == [':TOP', '3', '1', '(:INSIDE 3)']
    assert row['preflight'] == ['STORAGE-CONDITION', '2']
for row in rows['LITERAL']:
    assert row['packet'] == ['STORAGE-CONDITION']
    assert row['used'] + 44 == row['maxWords']

profiles = list(product(hosts, engines, binary, binary))
for kind in ['LIVE', 'BOUND']:
    assert Counter(map(profile, rows[kind])) == Counter(profiles)
assert Counter(profile(r) for r in rows['DEMAND']) == Counter(p for p in profiles for _ in range(12))
assert Counter((profile(r), r['source'], r['mode']) for r in rows['FULL']) == Counter(product(profiles, triggers, modes))
assert Counter((profile(r), r['mode']) for r in rows['EXIT']) == Counter(product(profiles, actions))

charges = defaultdict(set)
codes = {'exact': 29, 'parent': 29, 'callback': 36, 'debug': 36, 'restart': 36, 'decline': 12}
destinations = hard = 0
for group in profiles:
    records = {kind: [r for r in rows[kind] if profile(r) == group] for kind in ['LIVE', 'BOUND', 'DEMAND', 'FULL', 'EXIT']}
    live, bound = records['LIVE'][0], records['BOUND'][0]
    m, b = live['heap']['maxWords'], live['recoveryWords']
    assert m >= b > 0 and b == bound['peak'] == max(r['total'] for r in records['DEMAND'])
    assert live['paths'] == len(records['FULL']) and live['stops'] == len(triggers) * 2
    for r in records['FULL']:
        mode = r['mode']
        partial = 3 if r['source'] == 'rest' else 0
        assert r['marks'][0] == ['BEGIN', 0, m - b - partial]
        assert r['marks'][1][:2] == ['HANDLER', partial]
        assert (r['invocations'] > 0) == (r['backend'] == 'native')
        labels = [point[0] for point in r['marks']]
        assert labels.count('HANDLER') == labels.count('CLEANUP') == 1
        assert labels.count('PENDING') == int(mode == 'callback')
        assert labels.count('SELECTED') == int(mode != 'decline')
        charge = r['total'] - partial
        charges[mode].add(charge)
        assert charge == codes[mode] and charge <= b
    high = max(mark[2] for r in records['FULL'] for mark in r['marks'])
    assert high == live['high'] <= m
    visits = 0
    for r in records['EXIT']:
        assert r['ordinary'] == m - b
        assert (r['invocations'] > 0) == (r['backend'] == 'native')
        counts = Counter(name for name, _ in r['marks'])
        assert counts['PAD'] == counts['HANDLER'] == counts['CLEANUP']
        assert counts['PAD'] == (4 if r['mode'] == 'SEQUENCE' else 1)
        visits += counts['PAD']
        assert r['state'] == [str(visits)] * 3 + [':OUTER', 'STORAGE-CONDITION']
        if r['mode'].endswith('-LIMIT'):
            assert 'heap word limit exceeded' in r['error'] and ['HARD', m] in r['marks']
            hard += 1
        else:
            assert r['result'] == ['STORAGE-CONDITION', ':OUTER']
            destinations += counts['PAD']
    report('PROFILE', arch=group[0], engine=group[1], checks=group[2], stress=group[3],
           peak=high, limit=m, reserve=b, fullInvocations=sum(x['invocations'] for x in records['FULL']),
           exitInvocations=sum(x['invocations'] for x in records['EXIT']), live=live['heap']['usedWords'])
report('CHARGES', **{mode: sorted(counts) for mode, counts in charges.items()})
report('PROGRAMS', **{k.lower(): len(v) for k, v in rows.items()}, transfers=destinations, hardLimit=hard)
