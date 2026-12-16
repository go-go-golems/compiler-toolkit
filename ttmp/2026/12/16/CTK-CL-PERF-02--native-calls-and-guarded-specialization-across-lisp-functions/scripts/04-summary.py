"""Audit a complete helper rotation and report per-order deltas (no clocks)."""
from pathlib import Path
from math import ceil
import runpy
import sys

ticket = Path(__file__).resolve().parents[1]
if len(sys.argv)==1:
    sys.argv.append(str(ticket/'sources/clperf02-helpers.jsonl'))
study = runpy.run_path(str(ticket.parent/'CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py'))
assert study['helpers']
timings, setup = study['timings'], study['setup']
print('order','control','load_delta_ms','load_delta_bytes','peak_delta_MiB','first_delta_us',
      'steady_saved_us','speedup','load_only_payback_calls',sep='\t')
for i in study['rounds']:
    current = timings[i,'helper','numeric',256]
    install = setup[i,'helper']
    for control in ['combined','vm']:
        base = timings[i,control,'numeric',256]
        old = setup[i,control]
        load = install['load_ms']-old['load_ms']
        saving = base['wall_us']-current['wall_us']
        cross = ceil(max(0,load)*1000/saving) if saving>0 else 'never'
        print(i,control,round(load,3),install['load_bytes']-old['load_bytes'],
              round(install['peak_MiB']-old['peak_MiB'],2),round(current['first_us']-base['first_us'],3),
              round(saving,3),round(base['wall_us']/current['wall_us'],2),cross,sep='\t')
