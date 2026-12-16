"""Compare isolated SBCL attempts with ordered RT evidence on the same host.

Keep diagnostic equality separate from pass/fail equality. A failure report
can include an object identity, a pathname or randomized inputs.
"""
from collections import Counter
from pathlib import Path
import argparse
import csv
import gzip
import json
import re
import runpy

here = Path(__file__).resolve().parent
ledger = runpy.run_path(str(here / '71-ledger.py'))
sources = ledger['sources']
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('printer', type=Path)
parser.add_argument('other', type=Path)
parser.add_argument('--save', action='store_true')
args = parser.parse_args()
ordered = ledger['frame'](sources / '74-ordered-log.txt.gz')
ledger['check'](ordered, 'ordered', ledger['registry'])
registry = {entry['name']: entry for entry in ledger['registry']}
prior = {row[0]: row for row in ordered['rows']}
controls = ['SYMBOL-FUNCTION.ERROR.5', 'NSTRING-UPCASE.11', 'NSTRING-DOWNCASE.11']
assert all(prior[name][-1] == 'pass' for name in controls)

# Describe the printed difference separately. Never change the report
# carried in the ledger or classify test outcomes by these tokens.
def difference(a, b):
    if a == b:
        return '-'
    tokens = re.compile(rb'\{[0-9A-F]+\}>')
    if tokens.sub(b'{id}>', a) == tokens.sub(b'{id}>', b):
        return 'object-token'
    paths = re.compile(rb'j[0-9]+/tmp/ctk-rt-[a-zA-Z0-9]+')
    if paths.sub(b'job/tmp/private', a) == paths.sub(b'job/tmp/private', b):
        return 'job-path'
    return 'other'


rows, diagnostics = {}, {}
for group, path in [('printer', args.printer), ('other', args.other)]:
    expected = [name for name, row in prior.items() if row[-1] in ('fail', 'timeout')
                and (registry[name]['chapter'] == 'printer') == (group == 'printer')]
    if group == 'other':
        expected.extend(controls)
    records = ledger['frame'](path)
    assert len(records) == len(expected)
    for name, data in zip(expected, records):
        assert data['flags'] == ordered['flags']
        ledger['check'](data, 'fresh', [registry[name]], summary=False)
        row, = data['rows']
        assert row[:-1] == prior[name][:-1]
        before, now = prior[name][-1], row[-1]
        a = ordered['failures'].get(name, '').encode()
        b = data['failures'].get(name, '').encode()
        same = 'absent' if not (a or b) else 'same' if a == b else 'different'
        rows[name] = [name, registry[name]['chapter'], before, now, same, difference(a, b), len(a), len(b)]
        diagnostics.update(data['failures'])
        if before != now:
            print('Disposition changed', name, before, '->', now)
print('Ordered, fresh, report', Counter(tuple(row[2:5]) for row in rows.values()))
print('Printed differences', Counter(row[5] for row in rows.values() if row[5] != '-'))
print('Fresh RT failure reports', len(diagnostics), 'total bytes', sum(row[-1] for row in rows.values()))
if args.save:
    with (sources / '75-fresh-comparison.tsv').open('w') as file:
        writer = csv.writer(file, delimiter='\t', lineterminator='\n')
        writer.writerow(['name', 'chapter', 'ordered', 'fresh', 'diagnostic', 'difference', 'ordered_bytes', 'fresh_bytes'])
        writer.writerows(rows[name] for name in registry if name in rows)
    text = (json.dumps(diagnostics, indent=2, ensure_ascii=False) + '\n').encode()
    (sources / '75-fresh-failures.json.gz').write_bytes(gzip.compress(text, mtime=0))
