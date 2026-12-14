"""Compare credited manifests against both modes of the merged file list."""
import json, subprocess, sys
from pathlib import Path
from collections import Counter
sources = Path(__file__).parents[1]/'sources'
ds = [json.loads(s) for filename in ['records.jsonl', *sys.argv[1:]]
      for s in (sources/filename).read_text().splitlines()]
files = subprocess.check_output(['git','ls-tree','--name-only','a2ec1af:apps/js/test'],text=True).splitlines()
expected = [mode+'/test/'+f for mode in ('checks-off','checks-on') for f in sorted(files) if f.endswith('.test.ts')]
for d in ds:
    if d['suite'] != 'test/apps/js': continue
    data = {l['item']:l for l in d['lines']}
    modes = Counter(l['key'] for l in data.values())
    missing = [x for x in expected if x not in data]
    totals = {mode:sum(l['passed'] for l in data.values() if l['key']==mode) for mode in modes}
    print(d['id'], d['arch'], d['jobs'],len(data), modes, totals, 'exact prefix:',set(data)==set(expected[:len(data)]))
    if missing:
        ref = next(s for s in ds if s['arch']==d['arch'] and s['id']=='r6620')
        delta = sum(l['passed'] for l in ref['lines'] if l['item'] in missing)
        print('missing',len(missing), missing[0], 'through',missing[-1], 'explains',delta,'cases')
