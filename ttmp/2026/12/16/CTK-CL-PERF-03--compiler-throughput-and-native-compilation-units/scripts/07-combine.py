"""Compare audited rotations. Pair within each run and order before pooling."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
data = here.parent/'sources'
runs = []
for label in sys.argv[1:] or ['perf03-install', 'perf03-repeat']:
    sys.argv = [str(here/'05-summary.py'), str(data/(label+'.jsonl'))]
    with redirect_stdout(StringIO()):
        run = runpy.run_path(sys.argv[0])
    assert label == run['identity'][3]
    runs.append(run)

version, = {r['identity'][:3] for r in runs}
print('Toolchain', version)
stats = runs[0]['stats']
keys = ['restore_ms','restore_cpu_ms','through_first_ms','through_all_ms','batch_us_per_call',
        'process_ms','peak_MiB','ready_liveBytes','partial_liveBytes','edit_ms','replace_ms']
variants = runs[0]['policies']
observed = [[run['observations'][i,x] for x in variants] for run in runs for i in run['orders']]
print('variant',*variants,sep='\t')
for key in keys:
    print(key,*(stats([row[j][key] for row in observed]) for j in range(len(variants))),sep='\t')
print('paired','metric','lower / equal / higher','median [low, high]',sep='\t')
for a,b in [('group','separate'), ('lean','group'), ('entry','group'), ('group','vm')]:
    for key in keys:
        diffs = [row[variants.index(a)][key]-row[variants.index(b)][key] for row in observed]
        print(a+' minus '+b, key, '/'.join(str(sum(1 for x in diffs if p(x))) for p in
                [lambda x:x<0, lambda x:x==0, lambda x:x>0]), stats(diffs), sep='\t')
