"""Compare one CTK profile to SBCL's ordered RT observations by identity.

The two result fields state agreement with RT's expectations. Two failures
need separate inspection of the actual packets before claiming agreement.
"""
import argparse
import csv
import sys
from collections import Counter
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('ctk', type=Path, help='A single CTK observation TSV from 03-ledger.py')
parser.add_argument('--rows', action='store_true', help='Write the complete join to stdout')
args = parser.parse_args()
sources = Path(__file__).resolve().parents[1] / 'sources'


def read(path):
    with path.open() as src:
        observations = list(csv.DictReader(src, delimiter='\t'))
    by_name = {row['name']: row for row in observations}
    assert len(by_name) == len(observations), f'duplicate identities in {path}'
    return by_name


ref = read(sources / '71-reference.tsv')
candidate = read(args.ctk)
assert len(ref) == 21829
extra = [name for name in candidate if name not in ref]
assert extra in ([], ['DISASSEMBLE.ERROR.3'])
counter = Counter()
writer = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
if args.rows:
    writer.writerow(['name', 'chapter', 'reference', 'sbcl', 'stock', 'ctk', 'native_entries'])
for name in [*ref, *extra]:
    left, right = ref.get(name), candidate.get(name)
    common = left or right
    state = common['reference']
    if left and right:
        assert left['chapter'] == right['chapter'] and state == right['reference'], name
    sbcl = left['ordered'] if left else 'unregistered'
    ctk = right['result'] if right else 'unobserved'
    if right:
        assert ctk in ('pass', 'fail', 'omitted'), name
        assert (ctk == 'omitted') == (state == 'omitted-by-doit'), name
    counter[state, sbcl, ctk] += 1
    if args.rows:
        writer.writerow([name, common['chapter'], state, sbcl, left['stock'] if left else '',
                         ctk, right['native_entries'] if right else ''])

out = sys.stderr if args.rows else sys.stdout
print(args.ctk.name, 'CTK identities', len(candidate), 'SBCL identities', len(ref), file=out)
print('registry-state SBCL CTK names', file=out)
for (state, sbcl, ctk), count in sorted(counter.items()):
    print(state, sbcl, ctk, count, file=out)
print('Eligible and observed by both', sum(counter['pending', s, c]
      for s in ('pass', 'fail') for c in ('pass', 'fail')), file=out)
