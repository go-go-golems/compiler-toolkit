"""Summarize the JS-only control in MiB. Accept an archived cl/rss-js request."""
from pathlib import Path
import gzip
import json
import sys

logs = Path(__file__).resolve().parent.parent/'sources'
suite = sys.argv[2] if len(sys.argv)>2 else 'js'
print('arch','node','step','rss','anon','rw-8.rss','rw-8.count','libc.arena','libc.mapped','physical',
      'used','new.physical','old.physical','old.used','large.used','option','poolChunks',sep='\t')
for arch in ['x64','arm64']:
    with gzip.open(logs/f'41-{suite}-{sys.argv[1]}-{arch}.txt.gz','rt') as stream:
        assert next(stream).strip().endswith('its items passed')
        steps=[]
        marks={}
        for line in stream:
            if ' | CHUNKS ' in line:
                point=json.loads(line.split(' | CHUNKS ')[1])
                marks[point['step']]=point
            if ' | OPTIONS ' in line:
                options=json.loads(line.split(' | OPTIONS ')[1])
                assert options['arch']==arch
            if ' | SYNTHETIC ' not in line:
                continue
            r=json.loads(line.split(' | SYNTHETIC ')[1])
            steps.append(r['step'])
            total,libc,heap,spaces=(r[k] for k in ('total','libc','heap','spaces'))
            n,rss=next((n,rss) for k,n,rss in r['rw'] if k=='rw-8')
            fields=[total['rss'],total['anon'],rss,libc['arena'],libc['mapped'],heap['physical'],
                    heap['used'],spaces['new_space'][2],spaces['old_space'][2],spaces['old_space'][1],
                    spaces['large_object_space'][1]]
            values = [round(v/2**20,4) for v in fields]
            marker=marks.get(r['step'],{})
            print(arch,options['node'],r['step'],*values[:3],n,*values[3:],marker.get('option','-'),
                  marker.get('total','-'),sep='\t')
        assert steps==['base','held','released','repeat','request']
