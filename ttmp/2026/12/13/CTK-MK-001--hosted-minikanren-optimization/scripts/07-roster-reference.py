"""Generate complete hosted-miniKanren schedules and direct enumerations.
Run after scripts/02-reference.sh DIR. Writes only the generated Racket file
and raw schedules to DIR. The offline fixture stores canonical counts and hashes.
"""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

work = Path(sys.argv[1]).resolve()
app = Path('apps/minikanren')
calendar = json.loads((app / 'examples/on-call.json').read_text())
days = calendar['week'] * calendar['weeks']
rest = calendar['restDays']
horizons = list(range(len(calendar['week']), len(days) + 1, len(calendar['week'])))
staff = calendar['staff']

# The Racket program uses one relation listing qualified people per duty.
# Disequality is native to Racket and is independent of the CTK rest table.
source = ['#lang racket', '(require hosted-minikanren)', '(defrel (candidate day who) (conde']
for d, service in enumerate(days, 1):
    for p in staff:
        if service in p['skills'] and d not in p['off']:
            source.append(f"  [(== day {d}) (== who '{p['id']})]")
source.append('))')
for h in horizons:
    names = [f'p{d}' for d in range(1, h+1)]
    names_s = ' '.join(names)
    source.append(f'(for ([row (run* (q) (fresh ({names_s})')
    for i, name in enumerate(names):
        source.append(f'  (candidate {i+1} {name})')
        for old in names[max(i-rest, 0):i]:
            source.append(f'  (=/= {name} {old})')
    source.append(f'  (== q (list {names_s}))))])')
    source.append(f'  (displayln (string-join (map symbol->string row) " ")))')
rkt = work / 'roster.rkt'
rkt.write_text('\n'.join(source) + '\n')
with (work / 'roster.txt').open('w') as out:
    subprocess.run(['racket', '-S', str(work), '-S', str(work/'dep-threading/threading-lib'),
                    '-S', str(work/'dep-classes/syntax-classes-lib'), str(rkt)], check=True, stdout=out)

actual = {h: [] for h in horizons}
for line in (work / 'roster.txt').read_text().splitlines():
    actual[len(line.split())].append(line)
schedules = [()]
evidence = []
for day, skill in enumerate(days, 1):
    schedules = [(*prior, p['id']) for prior in schedules for p in staff
                 if p['id'] not in prior[max(0, len(prior)-rest):]
                 and day not in p['off'] and skill in p['skills']]
    if day in horizons:
        rows = sorted(' '.join(seq) for seq in schedules)
        if rows != sorted(actual[day]):
            raise ValueError(f'Racket and direct enumeration differ at day {day}')
        digest = hashlib.sha256(''.join(row+'\n' for row in rows).encode()).hexdigest()
        evidence.append(dict(days=day, count=len(rows), sha256=digest))
        print(evidence[-1], flush=True)
(app / 'test/roster.json').write_text(json.dumps(evidence, indent=2)+'\n')
