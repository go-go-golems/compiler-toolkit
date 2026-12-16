"""Compare repeated histories on the same registered, fresh-world inputs."""
from hashlib import sha256
from pathlib import Path
import argparse
import gzip
import json
import re
import runpy

ledger = runpy.run_path(str(Path(__file__).with_name('71-ledger.py')))
registry = {entry['name']: entry for entry in ledger['registry']}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('log', type=Path)
args = parser.parse_args()
records = ledger['frame'](args.log)
baseline = ledger['frame'](ledger['sources'] / '74-ordered-log.txt.gz')
isolated = json.loads(gzip.decompress((ledger['sources'] / '75-fresh-failures.json.gz').read_bytes()))
pairs = [('FORMAT.E.1', 'FORMAT.E.2'), ('READ-SYMBOL.24', 'APROPOS-LIST.ERROR.2')]
assert len(records) == 4 * len(pairs)
for index, (prior, target) in enumerate(pairs):
    reports = []
    for i, include in enumerate((False, True, True, False)):
        data = records[4 * index + i]
        names = [prior, target] if include else [target]
        assert data['flags'] == baseline['flags']
        ledger['check'](data, 'fresh', [registry[n] for n in names], summary=False)
        report = data['failures'].get(target, '')
        reports.append(report)
        print([(row[0], row[-1]) for row in data['rows']], 'target bytes', len(report.encode()),
              'sha256', sha256(report.encode()).hexdigest())
    a, b, c, d = reports
    print('Repeated alone identical', a == d, 'repeated together identical', b == c,
          'alone and together identical', a == b)
    print('Alone matches independent isolated trial', a == isolated[target],
          'with predecessor matches full ordered trial', b == baseline['failures'][target])
    if a and b:
        if target == 'FORMAT.E.2':
            for report in (a, b):
                print('First input reported by RT', report.split('Actual value:')[1].split()[0].lstrip('('))
        else:
            # READ-SYMBOL.24 constructs 0–3 digits, two letters, then
            # 0–3 digits. Only tokens containing X can occur in this list.
            def printed(text):
                return {s for word in text.split('Actual values:')[1].split()
                        for s in [word.strip('()')] if 'X' in s and re.fullmatch('[0-9]{0,3}[A-Z]{2}[0-9]{0,3}', s)}
            added = sorted(printed(b) - printed(a))
            print('Extra matching tokens', len(added), added)
            print('Missing matching tokens', sorted(printed(a) - printed(b)))
