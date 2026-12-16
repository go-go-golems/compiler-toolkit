"""Reconstruct the historic physical peak and release endpoints without rerunning them."""
from pathlib import Path
import json
import gzip

root = Path(__file__).resolve().parent/'../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources'
print('request','arch','backend','checks','schedule','phase','edits','calls','held','heap.words','programs',
      'mapped.windows','live.code.MiB','host.rss.MiB','host.used.MiB','host.total.MiB','host.buffers.MiB',sep='\t')
for request in ['r10557','r10636']:
    for arch in ['x64','arm64']:
        for backend in ['vm','native']:
            with gzip.open(root/(request+'-'+backend+'@'+arch+'.txt.gz'),'rt') as fh:
                assert next(fh).strip().endswith('its items passed')
                for line in fh:
                    if ' | START ' in line:
                        start=json.loads(line.split(' | START ')[1])
                        assert (start['arch'],start['backend'])==(arch,backend)
                    if ' | SAMPLE ' not in line:
                        continue
                    row=json.loads(line.split(' | SAMPLE ')[1])
                    phase=row['phase']
                    if phase.startswith('growth-') and row['edits']!=754: continue
                    if phase=='drain' and row['held']: continue
                    if phase.endswith('-held') and phase!='growth-held': continue
                    host=row['host']
                    print(request,arch,backend,int(start['checks']),start['scale'],phase,row['edits'],
                          row['packets'],row['held'],row['heap']['usedWords'],row['programs'],host['windows'],
                          *[round(v/2**20,3) for v in (row['native']['liveBytes'],host['rss'],host['heapUsed'],
                          host['heapTotal'],host['arrayBuffers'])],sep='\t')
