"""Classify registry metadata only. No evaluation of the suite or its forms."""
from collections import Counter
import csv
from pathlib import Path

root = Path(__file__).resolve().parents[6]
inventory, = root.glob('ttmp/*/*/*/CTK-CL-006--*/sources/inventory.tsv')
ledger, = root.glob('ttmp/*/*/*/CTK-CL-012--*/sources/vm-fixed-set.tsv')


def rows(path):
    with path.open() as f:
        return list(csv.DictReader(f, delimiter='\t'))


registered = rows(inventory)
matched = {row['name'] for row in rows(ledger) if row['outcome'] == 'match'}
conditions = [row for row in registered if row['chapter'] == 'conditions']
signal = [row for row in registered if 'SIGNALS-ERROR' in row['helper_names'].split(',')]
both = [row for row in signal if row['chapter'] == 'conditions']
print('registry', len(registered), 'previously matched', len(matched))
for group, subset in [('condition chapter', conditions), ('SIGNALS-ERROR', signal), ('both', both)]:
    print(group, len(subset), 'previous matches', len(matched.intersection(r['name'] for r in subset)))
    print('  origins', Counter(r['origin'] for r in subset))
    print('  classifications at CL-006', Counter(r['classification'] for r in subset))
print('union', len(conditions) + len(signal) - len(both))
for path, count in sorted(Counter(r['file'] for r in conditions).items()):
    print(path, count)
print('signal by chapter')
for chapter, count in Counter(r['chapter'] for r in signal).most_common():
    print(chapter, count)
