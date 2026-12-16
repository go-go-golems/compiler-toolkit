"""Verify a sequence of fresh-world replays against the pinned inventory."""
from pathlib import Path
import argparse
import json
import runpy

here = Path(__file__).resolve().parent
ledger = runpy.run_path(str(here / '71-ledger.py'))
registry = {entry['name']: entry for entry in ledger['registry']}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('log', type=Path)
parser.add_argument('--save', metavar='LABEL')
args = parser.parse_args()
records = ledger['frame'](args.log)
assert records
details = []
for index, data in enumerate(records, 1):
    names = [row[0] for row in data['rows']]
    assert names and len(names) == len(set(names))
    manifest = [expected for name, expected in registry.items() if name in names]
    assert all(entry['state'] == 'pending' for entry in manifest)
    assert data['flags'] == records[0]['flags']
    failed = ledger['check'](data, 'fresh', manifest)
    print('Trial', index, 'scratch/foo.txt', data['scratchFile'])
    for name, state, notes, expected_failure, result in data['rows']:
        print(name, result)
    details.append({'trial': index, 'scratchFile': data['scratchFile'],
                    'results': {row[0]: row[-1] for row in data['rows']},
                    'failures': data['failures']})
if args.save:
    target = ledger['sources'] / (args.save + '.json')
    target.write_text(json.dumps(details, indent=2, ensure_ascii=False) + '\n')
