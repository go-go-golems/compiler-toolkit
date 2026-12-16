"""Reconstruct the union of named ANSI comparisons. Run from the repository root.
The supplementary long-method-combination source is absent from the pinned
registry. Its 28 results are separate and never enter this calculation.
"""
from collections import Counter
from pathlib import Path
import json

ticket = Path(__file__).resolve().parents[1]
out = ticket / 'sources'
inventory = Path('ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv')
history = [
    Path('ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-vm-cl011.tsv'),
    Path('ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/sources/ansi-vm-cl013.tsv'),
    Path('ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/numbers-results.tsv'),
    Path('ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/30-results.tsv'),
    Path('ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/40-results.tsv'),
    Path('ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/40-results.tsv'),
    Path('ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/40-results.tsv'),
    Path('ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/21-results.tsv'),
]


def table(file):
    first, *records = file.read_text().splitlines()
    header = first.split('\t')
    for line in records:
        fields = line.split('\t')
        assert len(fields) == len(header), (file, fields[:2])
        yield dict(zip(header, fields))


def paired(file):
    for row in table(file):
        if row.get('history') != 'upstream-only' and json.loads(row.get('vm', row.get('packet'))) is not None:
            yield row['id']



def ledger():
    registered = {r['name']: r['chapter'] for r in table(inventory)}
    prior = set().union(*(set(paired(f)) for f in history))
    assert len(prior) == 13999 and len(registered) == 21829
    seen, excluded, hits = set(), set(), set()
    for source in ('30', '35', '36', '37'):
        file = out / (source + '-results.tsv')
        for row in table(file):
            name = row['id']
            assert name not in seen and registered[name] == row['chapter'], (name, row['chapter'])
            seen.add(name)
            if row['history'] == 'upstream-only':
                assert row['outcome'] == 'missing-binding' and json.loads(row['vm']) is None
                excluded.add(name)
                continue
            assert row['history'] == ('prior' if name in prior else 'new'), name
            assert row['outcome'] == 'match', name
            assert json.loads(row['vm']) == json.loads(row['expected']), name
            hits.add(name)
    assert excluded == {'DOCUMENTATION.FUNCTION.T.9'}
    assert len(hits) == 2340 and len(hits & prior) == 1299
    union = prior | hits
    assert union <= registered.keys()
    groups = [prior, hits & prior, hits - prior, excluded, union, registered.keys() - union, registered]
    counts = [Counter(registered[key] for key in group) for group in groups]
    output = ['chapter\tprevious\trepeated\tnew\tunpaired-here\tpaired\tremaining\tregistered']
    for chapter in sorted(set(registered.values())):
        output.append('\t'.join([chapter] + [str(col[chapter]) for col in counts]))
    output.append('total\t' + '\t'.join(str(len(group)) for group in groups))
    (out / '42-coverage.tsv').write_text('\n'.join(output) + '\n')
    print(output[-1])
    return union


if __name__ == '__main__':
    ledger()
