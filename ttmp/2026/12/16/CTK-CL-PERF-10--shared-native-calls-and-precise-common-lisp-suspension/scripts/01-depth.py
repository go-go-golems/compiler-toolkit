"""Offline paired differences from Gate timing r11047. No new timings."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import runpy
from statistics import median

root = Path(__file__).resolve().parents[2]
source = root / 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification'
read = runpy.run_path(str(source/'scripts/25-summary.py'))
spec = runpy.run_path(str(source/'scripts/24-boundary.py'))
with redirect_stdout(StringIO()):
    rotations, measurements, _, raw = read['audit'](spec, source/'sources/clperf07-boundary.jsonl')
rows = {(r['order'],r['name'],r['n']):r for r in raw
        if r['phase']=='steady' and r['engine']=='stack'}


def difference(i, depth, a, b):
    return measurements[i, 'stack', a, depth]['wall_us'] - measurements[i, 'stack', b, depth]['wall_us']


print('depth','contrast','pairs','median_us','min_us','max_us',
      'increment_per_extra_caller_us','published','invocations','modeled_invocations',sep='\t')
for n in spec['depths']:
    for a,b in [('inspect','descend'),('fetch','inspect'),('allocate','fetch')]:
        x = [difference(i,n,a,b) for i in rotations]
        change = [difference(i,n,a,b)-difference(i,0,a,b) for i in rotations]
        def count(which):
            total, = {r['counters'][which] / r['count'] for i in rotations for r in [rows[i,a,n]]}
            return int(total)
        print(n,a+'-'+b,len(x),round(median(x),4),round(min(x),4),round(max(x),4),
              round(median(change)/n,4) if n else '-',
              count('stackPublished'),count('invocations'),1+spec['services'][a],sep='\t')
