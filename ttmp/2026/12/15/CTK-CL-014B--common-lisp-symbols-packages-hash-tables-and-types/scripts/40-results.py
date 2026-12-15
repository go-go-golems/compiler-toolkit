"""Read a cl/ansi-identity Gate log, check conservation and save review records."""
from collections import Counter
from pathlib import Path
import json
import sys

ticket = Path(__file__).resolve().parents[1]
evidence = ticket / 'sources'
ledger = dict(line.split('\t') for line in (ticket / 'scripts/40-reviewed.tsv').read_text().splitlines()[1:])
seen = {}
counts = Counter()
reference = {}
unavailable = {}
results = ['id\tchapter\thistory\tfixtures\toutcome\tdetail\texpected\tvm']
outside = ['id\tchapter\torigin\tfile\thelper_names\tfirst_dependency']
summary = []
for line in Path(sys.argv[1]).read_text().splitlines():
    event, *args = line.split('\t')
    if event in {'OUTSIDE', 'RESULT'}:
        name, chapter = args[:2]
        assert name not in seen, name
        counts[chapter] += 1
        seen[name] = 'execute' if event == 'RESULT' else args[-1]
    if event == 'SBCL':
        name, history, packet = args
        assert name not in reference
        reference[name] = history, packet
    elif event == 'UNAVAILABLE':
        name, detail = args
        assert name not in unavailable
        unavailable[name] = detail
    elif event == 'OUTSIDE':
        outside.append('\t'.join(args))
    elif event == 'RESULT':
        name, chapter, history, fixtures, outcome, detail, expected, vm = args
        assert outcome == 'match' and json.loads(expected) == json.loads(vm), name
        if history == 'upstream-only':
            assert name in unavailable and name not in reference
        else:
            assert reference[name] == (history, expected), name
        results.append('\t'.join(args))
    elif line.startswith(('CHAPTER ', 'REFERENCE ', 'SUMMARY ', 'CONTROL ')):
        summary.append(line)
assert seen == ledger and len(seen) == 2429
assert counts == {'symbols': 1145, 'packages': 500, 'types-and-classes': 626, 'hash-tables': 158}
assert len(reference) + len(unavailable) == len(results) - 1
assert sum(h == 'prior' for h, _ in reference.values()) == 51
assert summary[-1].startswith('CONTROL ')
totals = json.loads(summary[-2].removeprefix('SUMMARY '))
assert totals['distinct'] == 5756 + len(reference) - 51
for name, lines in [('results.tsv', results), ('outside.tsv', outside), ('summary.txt', summary),
                    ('upstream-only.tsv', ['id\treference_diagnostic'] +
                     [k + '\t' + v for k, v in unavailable.items()])]:
    (evidence / ('40-' + name)).write_text('\n'.join(lines) + '\n')
print(*summary, sep='\n')
