"""Reduce both recorded Gate logs. Never launch a program or use clocks."""
import itertools
import json
from pathlib import Path

sources = Path(__file__).resolve().parents[1]/'sources'
names = ['closures','closureWords','survivingClosures','allocations','collections','liveBefore','liveAfter',
         'liveWordsBefore','liveWordsAfter','instructions','calls','nativeCalls','nativeSteps','nativeRegions',
         'linked','retainedCode']
print('arch','checks','engine','transform','answer',*names,'creation_requests','live_mutable',sep='\t')
for arch in ('x64','arm64'):
    rows = {}
    controls = 0
    for line in (sources/f'31-final-{arch}.txt').read_text().splitlines():
        if '| CONTROLS ' in line:
            event = json.loads(line.split('| CONTROLS ',1)[1])
            assert event['linked'] == event['released'] and event['liveBytes'] == 0
            controls += 1
        if '| VISITOR ' not in line:
            continue
        row = json.loads(line.split('| VISITOR ',1)[1])
        assert row['arch'] == arch
        key = (row['checks'],row['engine'],row['transform'])
        assert key not in rows
        rows[key] = row
    assert controls == len(rows) == 8
    for flags in itertools.product(('off','on'),('vm','native')):
        a,b = (rows[(*flags,t)] for t in (False,True))
        assert a['input'] == b['input']
        for r in (a,b):
            v = r['visitor']
            assert v['result'] == sum(i+16 for i in range(256))
            print(arch,*flags,r['transform'],v['result'],*(v[k] for k in names),v['requests'].get('closure',0),
                  json.dumps(v['liveMutable'],sort_keys=True,separators=(',',':')),sep='\t')
