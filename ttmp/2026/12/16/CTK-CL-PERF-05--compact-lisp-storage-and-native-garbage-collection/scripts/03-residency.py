"""Compare release and retention under the CL-018 edit protocol from downloaded Gate logs.

python3 scripts/03-residency.py r10557 [candidate-request ...]
Repeated cycles are reported for any request containing both repeated workers.
"""
import gzip
import json
from pathlib import Path
import sys

sources = Path(__file__).resolve().parent.parent/'sources'
mib = 2**20

def sessions(request, variant, arch):
    path = sources/f'{request}-{variant}@{arch}.txt.gz'
    with gzip.open(path, 'rt') as src:
        assert next(src).strip().endswith('its items passed')
        active = None
        for line in src:
            if ' | ' not in line:
                continue
            kind,_,body = line.split(' | ',1)[1].partition(' ')
            if kind=='START':
                assert active is None
                active = json.loads(body)
                rows,measures = [],[]
            elif kind=='SAMPLE':
                rows.append(json.loads(body))
            elif kind=='RESIDENCY':
                measures.append(json.loads(body))
            elif kind=='END':
                yield active, rows, measures, json.loads(body)
                active = None
            else:
                assert kind!='FAILURE'
        assert active is None

def read(request, backend, arch, repeat):
    variants = {}
    for start, rows, measures, end in sessions(request,('repeat-' if repeat else '')+backend,arch):
        p = start['plan']
        width = p['files']
        scale = start['scale']
        assert start['arch']==arch and start['backend']==backend and start['series']=='cohort'
        assert start['checks']==end['checks']
        assert (width,p['live'],p['population']) == (43,668,1709)
        assert end['edits']==start['expected']==2*width+(3 if repeat else 1)*(width+p['live'])
        assert end['packets']==end['edits']+sum(r['held']+r['active'] for r in rows)
        assert rows[0]['phase']=='base' and rows[-1]['phase']=='closed'
        assert rows[-1]['programs']==0 and rows[-1]['native']['liveBytes']==0
        for row in rows:
            live = row['active']+row['held']
            assert row['programs']==(0 if row['phase']=='closed' else rows[0]['programs']+live)
            windows = row['native']['linked']-row['native']['released']
            assert windows == (live if backend=='native' else 0)
            assert row['host']['windows']-rows[0]['host']['windows']==windows
        assert max(r['held'] for r in rows) == (width if scale=='release' else p['live'])
        fixed = [r for r in rows if r['phase'] in ('before-released','after-released')]
        assert len({(r['heap']['usedWords'],r['heap']['objects'],r['programs']) for r in fixed})==1
        # Fresh sessions can install different-width unsigned random seeds.
        # Compare the edit population above each recorded boot, not total words
        # across independently booted processes.
        for row in fixed:
            row['added'] = tuple(row['heap'][k]-rows[0]['heap'][k] for k in ['usedWords','objects'])
        if not repeat:
            fixed = fixed[-1:]
        assert len(measures)==(4 if repeat else 1)
        assert [r['edits'] for r in measures]==[r['edits'] for r in fixed]
        key = (start['checks'],scale)
        assert key not in variants
        variants[key] = fixed,measures
    expected = ['repeat'] if repeat else ['release','retain']
    assert set(variants)=={(check,scale) for check in [False,True] for scale in expected}
    return variants

for request in sys.argv[1:]:
    print(request,'release -> retain, after trim, MiB')
    print('arch backend checks live_words_release live_words_retain edit_words edit_objects delta_capacity_B delta_live_code_B rss_release rss_retain rss_delta anon_delta physical_v8_delta used_v8_delta arena_inuse_delta')
    for arch in ['x64','arm64']:
        for backend in ['vm','native']:
            pairs = read(request,backend,arch,False)
            for check in [False,True]:
                (r,), (m,) = pairs[check,'release']
                (s,), (n,) = pairs[check,'retain']
                assert (r['added'],r['programs']) == (s['added'],s['programs'])
                a,b=m['treated'],n['treated']
                print(arch,backend,int(check),r['heap']['usedWords'],s['heap']['usedWords'],*r['added'],
                      (s['heap']['capacityWords']-r['heap']['capacityWords'])*8,
                      s['native']['liveBytes']-r['native']['liveBytes'],
                      round(a['rss']/mib,2),round(b['rss']/mib,2),
                      *[round((b[k]-a[k])/mib,2) for k in ('rss','anonymous','v8Physical','v8Used','arenaUsed')])
    print(request,'release and retain, independent process counters, MiB except windows')
    print('arch backend checks scale windows code_live buffers external rss_before noop_rss_change trim_drop '
          'rss_after anon_after nonanon_after glibc_used glibc_free')
    for arch in ['x64','arm64']:
        for backend in ['vm','native']:
            pairs = read(request,backend,arch,False)
            for (check,scale),((row,),(sample,)) in sorted(pairs.items()):
                i,c,t = (sample[k] for k in ['initial','control','treated'])
                print(arch,backend,int(check),scale,row['host']['windows'],
                      *[round(x/mib,3) for x in (row['native']['liveBytes'],row['host']['arrayBuffers'],
                        row['host']['external'],i['rss'],c['rss']-i['rss'],c['rss']-t['rss'],t['rss'],
                        t['anonymous'],t['rss']-t['anonymous'],t['arenaUsed'],t['arenaFree'])])
    if (sources/f'{request}-repeat-vm@x64.txt.gz').exists():
        print(request,'before and after each peak, after trim, MiB')
        print('arch backend checks live_words rss[4] physical_v8[4]')
        for backend in ['vm','native']:
            for (check,_), (rows,obs) in read(request,backend,'x64',True).items():
                print('x64',backend,int(check),rows[0]['heap']['usedWords'],
                      *[round(o['treated'][k]/mib,2) for k in ('rss','v8Physical') for o in obs])
