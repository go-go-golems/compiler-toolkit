"""Count visits in the two Gate observations. No timing or heap size estimate."""
import json
from pathlib import Path

directory = Path(__file__).resolve().parent.parent / 'sources'

def read(label):
    lines = (directory / (label + '-counted.txt')).read_text().splitlines()
    rows = [json.loads(line[7:]) for line in lines if line.startswith('SERIES ')]
    return {(r['name'], r['stress']): r for r in rows}

whole, index = read('whole'), read('index')
assert whole.keys() == index.keys()
print('policy,program,round,collections,old_callbacks,new_callbacks,old_roots,new_roots,old_edges,new_edges,old_total,new_total')
for key, series in whole.items():
    for trial in ('first', 'second'):
        a, b = series[trial], index[key][trial]
        observations = ['collections', 'allocations', 'objects', 'symbols', 'withoutHome', 'packages', 'programs', 'primitives', 'usedWords']
        assert all(a[k] == b[k] for k in observations)
        print('stress' if key[1] else 'ordinary', key[0], trial, a['collections'],
              a['scanned'], b['scanned'], a['rootFields'], b['rootFields'], a['sideFields'], b['sideFields'],
              a['rootFields'] + a['sideFields'], b['rootFields'] + b['sideFields'], sep=',')
