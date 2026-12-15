"""Recount blocker sets rather than treating a helper mention as an automatic pass."""
import csv
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parents[6]
source, = root.glob('ttmp/*/*/*/CTK-CL-006--*/sources/inventory.tsv')
with source.open() as stream:
    rows = list(csv.DictReader(stream, delimiter='\t'))
print(len(rows), 'registered', Counter(r['status'] for r in rows))
reader = {r['name'] for r in rows if r['classification'] in {'reader', 'harness-and-reader'}}
signals = {r['name'] for r in rows if 'SIGNALS-ERROR' in r['helper_names'].split(',')}
for title, subset in [('reader', reader), ('signals-error', signals), ('intersection', reader & signals),
                      ('union', reader | signals)]:
    print(title, len(subset), Counter(r['classification'] for r in rows if r['name'] in subset))
