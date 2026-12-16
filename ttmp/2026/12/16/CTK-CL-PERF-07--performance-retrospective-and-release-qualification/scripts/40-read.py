"""Check the archived CL-018 observations before comparing memory in MiB.

Run from the ticket with "python3 scripts/40-read.py REQUEST". Give the saved
files the names 40-<backend>-<request>-<architecture>.txt.gz.
"""
from collections import defaultdict
from pathlib import Path
import gzip
import json
import sys

home = Path(__file__).resolve().parent.parent/'sources'
MIB = 1 << 20


def observations(request,suite,arch,group=40):
    name = home/f'{group}-{suite}-{request}-{arch}.txt.gz'
    with gzip.open(name,'rt') as f:
        assert next(f).strip().endswith('its items passed')
        events = None
        for line in f:
            if ' | ' not in line:
                continue
            action,_,message = line.split(' | ',1)[1].partition(' ')
            if action=='START':
                assert events is None
                events=defaultdict(list)
            if action in ('START','RESIDENCY','SAMPLE','PAGES','CHUNKS','END','MATCHED'):
                events[action].append(json.loads(message))
            if action=='MATCHED':
                yield events
                events=None
        assert events is None

def profile(events,arch,backend):
    start, = events['START']
    end, = events['END']
    matched, = events['MATCHED']
    scale=matched['scale']
    meta=(arch,backend,matched['policy'],scale)
    assert all((r['arch'],r['backend'],r['checks'],r['scale'])==(arch,backend,False,scale)
               for r in [start,end,matched])
    assert start['expected']==end['edits']==797 and end['released']==754
    assert start['series']=='cohort'
    samples=events['SAMPLE']
    first,point,closed=samples[0],samples[-2],samples[-1]
    assert [first['phase'],point['phase'],closed['phase']]==['base','after-released','closed']
    assert closed['native']['liveBytes']==closed['programs']==0
    assert end['packets']==797+sum(r['active']+r['held'] for r in samples)
    assert end['packets']==(3142 if scale=='release' else 13162)
    assert max(r['held'] for r in samples)==(43 if scale=='release' else 668)
    assert point['held']==0 and point['active']==43 and point['edits']==797
    for r in samples:
        total=r['held']+r['active']
        assert r['programs']==(0 if r['phase']=='closed' else first['programs']+total)
        n=r['native']
        assert r['host']['windows']-first['host']['windows']==n['linked']-n['released']==(total if backend=='native' else 0)
    residency, = events['RESIDENCY']
    assert (point['edits'],point['packets'])==(residency['edits'],residency['packets'])
    steps=['first','second','collected']
    if matched['policy'] in ['reuse','bounded']:
        steps+=['grown','dropped']
    if matched['policy'] in ['reuse','pressure','pool','bounded']:
        steps+=['ordinary','pressure']
    assert [row['step'] for row in events['PAGES']]==steps
    a,b,c=events['PAGES'][:3]
    for row in events['PAGES']:
        assert all(row[k]==matched[k] for k in ('backend','scale','policy'))
        for k,v in row['total'].items():
            assert sum(rec[k] for rec in row['groups'].values())==v
    h=a['heap']
    t=residency['treated']
    now,boot=point['heap'],first['heap']
    assert (now['usedWords']-boot['usedWords'],now['objects']-boot['objects'])==(
        matched['addedWords'],matched['addedObjects'])
    work = dict(node=start['node'],words=matched['addedWords'],objects=matched['addedObjects'],
        programs=point['programs'],windows=point['host']['windows'])
    values=dict(preTrim=residency['control']['rss'],trimmed=t['rss'],first=a['total']['rss'],
        observation=a['total']['rss']-t['rss'],repeat=b['total']['rss']-a['total']['rss'],
        postGC=c['total']['rss'],postGCphysical=c['heap']['physical'],
        anon=a['total']['anon'],dirty=a['total']['dirty'],lazy=a['total']['lazy'],
        huge=a['total']['huge'],swap=a['total']['swap'],lisp=now['capacityWords']*8,
        codeLive=point['native']['liveBytes'],array=point['host']['arrayBuffers'],**h,**{f'libc.{k}':v for k,v in a['libc'].items() if k!='blocks'})
    for key in ['new_space','old_space','large_object_space','code_space','trusted_space']:
        for prefix,num in zip(['size','used','physical'],a['spaces'][key]):
            values[key+'.'+prefix]=num
    for key in ['heap','stack','file','window','exec','other']:
        values['mapped.'+key]=a['groups'].get(key,{}).get('rss',0)
    rw={k:v for k,v in a['groups'].items() if k.startswith('rw-')}
    for measure in ['rss','size','dirty','anon']:
        values['rw.'+measure]=sum(v[measure] for v in rw.values())
    assert values['rw.rss']+sum(v for k,v in values.items() if k.startswith('mapped.'))==values['first']
    return meta,work,values,rw

def compare(request,arch,backend):
    rows={}
    controls=[]
    for raw in observations(request,backend,arch):
        (_,_,policy,scale),work,values,bins=profile(raw,arch,backend)
        assert (policy,scale) not in rows
        rows[policy,scale]=values,bins
        controls.append(work)
    assert list(rows)==[('default','release'),('default','retain'),('small','retain'),('small','release')]
    assert all(w==controls[0] for w in controls),controls
    common = controls[0]
    (a,ab),(b,bb),(d,db),(c,cb)=rows.values()
    def emit(key,u,v,w,x):
        print(arch,backend,*common.values(),key,*[round(q/MIB,4) for q in (u,v,v-u,w,x,x-w,(x-w)-(v-u))],sep='\t')
    for field in a:
        emit(field,a[field],b[field],c[field],d[field])
    for key in sorted(set(ab)|set(bb)|set(cb)|set(db),key=lambda k:int(k[3:])):
        emit(key+'.rss',*[m.get(key,{}).get('rss',0) for m in [ab,bb,cb,db]])

if __name__=='__main__':
    print('arch','backend','node','added.words','added.objects','programs','windows','MiB',
          'default.release','default.retain','default.delta','small.release','small.retain','small.delta',
          'change.in.delta',sep='\t')
    for arch in (sys.argv[2:] or ['x64','arm64']):
        for backend in ['native','vm']:
            compare(sys.argv[1],arch,backend)
