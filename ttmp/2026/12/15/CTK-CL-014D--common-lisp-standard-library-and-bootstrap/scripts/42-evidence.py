"""Reconcile *identities*, not totals. Run from the repository root with the
cl/ansi-standard and cl/library-roles job logs, in that order. The pinned
source archive and the machine-specific diagnostics stay out of the tree."""
from collections import Counter
from pathlib import Path
import json
import sys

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


lines = Path(sys.argv[1]).read_text().splitlines()
entries = [s.split('\t', 1)[1] for s in lines if s.startswith('RESULT\t')]
summary, = [json.loads(s[8:]) for s in lines if s.startswith('SUMMARY ')]
approved = {r['id'] for r in table(ticket / 'scripts/40-reviewed.tsv') if r['review'] == 'execute'}
assert summary['failed'] == 0
assert len(entries) == len(approved) == summary['reviewed']
assert {r.split('\t')[0] for r in entries} == approved
header = 'id\tchapter\thistory\tfixtures\toutcome\tdetail\texpected\tvm\n'
originals = out / '40-results.tsv'
originals.write_text(header + '\n'.join(entries) + '\n')
for row in table(originals):
    expected, actual = json.loads(row['expected']), json.loads(row['vm'])
    if row['history'] != 'upstream-only':
        assert row['outcome'] == 'match'
    if row['outcome'] == 'match' and actual != expected:
        assert row['detail'] == 'empty vector contents'
    if row['outcome'] != 'match':
        assert row['outcome'] in {'archive-assertion', 'archive-difference'}
registered = {r['name']: r['chapter'] for r in table(inventory)}
prior = set().union(*(set(paired(f)) for f in history))
direct = set(paired(originals))
generated = set(paired(out / '21-results.tsv'))
assert not generated.intersection(prior | direct)
assert len(prior) == summary['previous']
assert len(direct - prior) == summary['additions']
assert len(direct) == summary['compared']
assert len(prior | direct) == summary['distinct']
union = prior | direct | generated
assert union <= registered.keys()
cohorts = [prior, direct & prior, direct - prior, generated, union, registered.keys() - union, registered]
columns = [Counter(registered[key] for key in cohort) for cohort in cohorts]
matrix = ['chapter\tprevious\trepeated\tnew-original\tnew-generated\tpaired\tremaining\tregistered']
for chapter in sorted(set(registered.values())):
    matrix.append('\t'.join([chapter] + [str(col[chapter]) for col in columns]))
matrix.append('total\t' + '\t'.join(str(len(c)) for c in cohorts))
(out / '40-coverage.tsv').write_text('\n'.join(matrix) + '\n')
report = [s for s in lines if s.startswith(('CHAPTER ', 'REFERENCE ', 'SUMMARY '))]
report.append(matrix[-1])
(out / '40-summary.txt').write_text('\n'.join(report) + '\n')
print(matrix[-1])

roles = Path(sys.argv[2]).read_text().splitlines()
cells = [s.split('\t', 1)[1] for s in roles if s.startswith('CELL\t')]
assert len({c.split('\t')[0] for c in cells}) == 978
(out / '01-after.tsv').write_text('name\trole\tstate\tinstalled\n' + '\n'.join(cells) + '\n')
(out / '01-after.txt').write_text('\n'.join(s for s in roles if s.startswith(
    ('REFERENCE ', 'COMPILE ', 'DO ', 'DO* ', 'LOOP ', 'ROLES ', 'ABSENT ', 'PROBE '))) + '\n')
