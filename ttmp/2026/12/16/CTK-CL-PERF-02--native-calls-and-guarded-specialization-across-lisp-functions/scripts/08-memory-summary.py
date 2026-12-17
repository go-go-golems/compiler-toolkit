"""Read cl/helper-memory logs downloaded with Gate log --tail 30, no execution."""
import json
from pathlib import Path

sources = Path(__file__).resolve().parents[1]/'sources'
labels = ['ready','loaded','fixed','large','private']
keys = ['rss','peak','heapTotal','heapUsed','external','arrayBuffers']
print('arch','order','phase','control_peak_MiB','helper_peak_MiB',
      *(k+'_delta_MiB' for k in keys),'objects_delta','used_bytes_delta','capacity_delta','code_bytes_delta',sep='\t')
for arch in ['x64','arm64']:
    records = {}
    for line in (sources/f'07-{arch}.txt').read_text().splitlines():
        if '| MEMORY ' not in line:
            continue
        engine,order,label,raw = line.split('| MEMORY ')[1].split(' ',3)
        row = json.loads(raw)
        row['peak'] = row['peakKiB']*1024
        key = (int(order),engine,label)
        assert key not in records
        records[key] = row
    assert len(records)==2*2*len(labels)
    for i in [0,1]:
        for phase in labels:
            a,b = (records[i,e,phase] for e in ['combined','helper'])
            def mib(n):
                return round(n/1048576,2)
            print(arch,i,phase,mib(a['peak']),mib(b['peak']),
                  *(mib(b[k]-a[k]) for k in keys),b['liveObjects']-a['liveObjects'],
                  b['used']-a['used'] if phase!='ready' else '-',b['capacity']-a['capacity'],b['code']-a['code'],sep='\t')
