"""Matched comparisons for the pressure and pool studies.

python3 scripts/41-read.py <pressure request> [<pool request> [<bounded request>]]
"""
from pathlib import Path
import runpy
import sys

baseline=runpy.run_path(str(Path(__file__).with_name('40-read.py')))
MIB=1<<20


def observations(request,suite,arch):
    expected = ([('pressure','retain'),('pressure','release'),('reuse','release'),('reuse','retain')]
                if suite=='pressure' else [(suite,'release'),(suite,'retain')])
    complete=[]
    common=None
    for raw in baseline['observations'](request,suite,arch,41):
        (_,_,policy,scale),work,values,_=baseline['profile'](raw,arch,'native')
        complete.append((policy,scale))
        if common is None:
            common=work
        assert common==work
        chunks={r['step']:r for r in raw['CHUNKS']}
        if suite in ('pool','bounded'):
            bounded=suite=='bounded'
            assert list(chunks)==(['collected','grown','dropped'] if bounded else [])+['ordinary','pressure']
            options=['--max-semi-space-size=1'] if bounded else []
            if arch=='x64':
                options.append('--trace-gc-nvp')
            elif not bounded:
                options.append('--no-memory-pool')
            ordinal=0
            for sample in chunks.values():
                assert sample['scale']==scale
                assert sample['option']==' '.join(options)
                if arch=='x64':
                    assert sample['total']==sample['local']+sample['shared']
                    assert sample['ordinal']>ordinal
                    ordinal=sample['ordinal']
        else:
            assert not chunks
        for row in raw['PAGES']:
            step=row['step']
            groups,total,heap,libc,spaces=(row[k] for k in ('groups','total','heap','libc','spaces'))
            fields = dict(rss=total['rss'],anon=total['anon'],dirty=total['dirty'],
                rw=sum(r['rss'] for k,r in groups.items() if k.startswith('rw-')),
                rw8=groups.get('rw-8',{}).get('rss',0),rw12=groups.get('rw-12',{}).get('rss',0),
                heap=groups['heap']['rss'],
                arena=libc['arena'],inUse=libc['inuse'],mapped=libc['mapped'],
                physical=heap['physical'],used=heap['used'],external=heap['external'],
                newPhysical=spaces['new_space'][2],oldPhysical=spaces['old_space'][2],
                oldUsed=spaces['old_space'][1],largeUsed=spaces['large_object_space'][1],
                liveCode=values['codeLive'],lispCapacity=values['lisp'])
            yield policy,scale,step,{**{k:v/MIB for k,v in fields.items()},
                'poolChunks':chunks.get(step,{}).get('total')}
    assert complete==expected,(complete,expected)


def diff(b,a):
    return {k:(v-a[k] if v is not None and a[k] is not None else None) for k,v in b.items()}


def compare(request,suite,arch):
    data={}
    for policy,scale,step,values in observations(request,suite,arch):
        data.setdefault(policy,{}).setdefault(step,{})[scale]=values
    for policy,steps in data.items():
        for stage,start,end in [('pressureEffect','pressure','ordinary'),('growth','collected','grown')]:
            if end in steps:
                steps[stage]={s:diff(steps[end][s],steps[start][s]) for s in ['retain','release']}
        for step,arms in steps.items():
            arms['delta']=diff(arms['retain'],arms['release'])
            for arm in ['release','retain','delta']:
                yield (request,arch,policy,step,arm),arms[arm]


header=False
for suite,request in zip(['pressure','pool','bounded'],sys.argv[1:]):
    for host in ['x64','arm64']:
        for scenario,row in compare(request,suite,host):
            if not header:
                print('request','arch','policy','step','schedule',*row,sep='\t')
                header=True
            print(*scenario,*['-' if v is None else round(v,4) for v in row.values()],sep='\t')
