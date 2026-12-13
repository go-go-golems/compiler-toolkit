"""Summarize the saved call edges by bytecode site. No compilation."""
import json
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'sources'
base, pilot = [json.loads((root / (name + '.json')).read_text())
               for name in ['loads', 'private-map']]
for key in ['stdout', 'renders', 'selected']:
    assert base[key] == pilot[key]
    print(key, base[key])

def counts(rows):
    return sum(r['calls'] for r in rows), sum(r['inclusiveIr'] for r in rows)

def report(run):
    rows = run['data']
    assert all(r['site'] != 'unknown@0' and 'key' in r for r in rows)
    calls = [r for r in rows if r['key'] == 'call']
    by_site = Counter()
    for r in calls:
        by_site[r['site']] += r['calls']
    print('instructions', run['instructions'])
    print('LoadICMiss calls, inclusive Ir', *counts(rows))
    print('named call, calls, inclusive Ir', *counts(calls))
    print('named call PCs', len(set(r['pc'] for r in calls)))
    for site, n in by_site.most_common():
        print(site, n)

report(base)
report(pilot)
delta = base['instructions'] - pilot['instructions']
print('fewer instructions', delta, f"{100 * delta / base['instructions']:.3f}%")
