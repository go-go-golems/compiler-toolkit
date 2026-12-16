"""Compare ordered chapter observations with the full CL-018 reference receipt.

Usage: python3 03-compare.py [path/to/CTK-CL-018-ticket/sources]
Run from any directory after collecting the two 13-*.gate.txt receipts.
Re-use the existing CL-018 verifier, including the archive, random seed,
order, active rows, result digest, per-chapter and native invocation checks.
"""
from collections import Counter
import csv
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

ticket = Path(__file__).resolve().parents[1]
release = ticket.parents[1] / '15/CTK-CL-018--common-lisp-release-qualification'
sources = Path(sys.argv[1]) if len(sys.argv) > 1 else release / 'sources'
chapters = 'symbols,hash-tables,packages,strings,characters,pathnames,files,streams,printer,reader'.split(',')


def selection_rows(path):
    with path.open() as source:
        rows = [r for r in csv.DictReader(source, delimiter='\t') if r['chapter'] in chapters]
    assert list(dict.fromkeys(r['chapter'] for r in rows)) == chapters
    return [(r['name'], r['chapter'], r['reference']) for r in rows], rows


def load(receipt, mode, selection):
    with TemporaryDirectory(prefix='cl-readback-') as tmp:
        stem = Path(tmp) / 'report'
        subprocess.run([sys.executable, str(release / 'scripts/03-ledger.py'),
                        '--packed', '--save', str(stem), str(receipt)], check=True)
        metadata = stem.with_suffix('.txt').read_text().splitlines()
        profile, = [s.split() for s in metadata if s.startswith('PROFILE ')]
        assert (profile[1], profile[4]) == (mode, selection)
        failures = json.loads(stem.with_suffix('.json').read_text())
        keys, rows = selection_rows(stem.with_suffix('.tsv'))
    if mode == 'native':
        for col in ('native_entries', 'native_invocations'):
            print(col, 'total', sum(int(r[col]) for r in rows),
                  'absent in', [r['name'] for r in rows if r[col] == '0'], flush=True)
    return keys, {r['name']: (r['result'], failures.get(r['name'])) for r in rows}


expected, full = load(sources / '15-vm-arm64.gate.txt', 'vm', 'all')
sbcl_keys, sbcl = selection_rows(sources / '71-reference.tsv')
assert sbcl_keys == expected
observed = {}
for engine in ('vm', 'native'):
    keys, observations = load(ticket / f'sources/13-{engine}.gate.txt', engine, ','.join(chapters))
    assert keys == expected
    observed[engine] = observations
print('Ordered identities and original dispositions', len(expected))
for chapter in chapters:
    names = [name for name, group, _ in expected if group == chapter]
    print(chapter, 'rows', len(names), 'matched (full, vm, native)',
          *(sum(data[n][0] == 'pass' for n in names) for data in (full, *observed.values())))
for left, right, label in ((full, observed['vm'], 'full/vm'), (full, observed['native'], 'full/native'),
                           (observed['vm'], observed['native'], 'vm/native')):
    print(label, 'changed outcomes', [n for n in left if left[n][0] != right[n][0]])
    print(label, 'changed diagnostics', [n for n in left if left[n][1] != right[n][1]])
for mode, rows in observed.items():
    print(mode, 'SBCL ordered / stock, CTK',
          dict(Counter((r['ordered'], r['stock'], rows[r['name']][0]) for r in sbcl)))
    for name, (status, diagnostic) in rows.items():
        if status == 'fail':
            print(mode, name, diagnostic.partition('\nActual value:\n')[2].strip())
