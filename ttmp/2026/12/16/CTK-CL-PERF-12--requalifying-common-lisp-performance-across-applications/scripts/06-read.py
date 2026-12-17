"""Read one installed graph trial. The event study reuses the schedule and paired contrasts."""
import json
from pathlib import Path
import runpy
from statistics import median
import sys

here = Path(__file__).resolve().parent
src = here.parent/'sources'
impact = runpy.run_path(str(here/'06-impact.py'))
stage = impact['stage']
variants = ('original','integrated')


def manifests():
    both = []
    for arch in ('x64','arm64'):
        log = (src/('06-graph-'+arch+'.txt')).read_text().splitlines()
        assert 'items passed' in log[0]
        both.append([line.split()[-2] for line in log if line.endswith('  SHA256SUMS')])
    assert both[0]==both[1] and len(both[0])==len(set(both[0]))==len(variants)
    return dict(zip(variants,both[0]))


def trials(raw,kind):
    prefix = 'clperf12-package-'+kind
    assert raw.stem in (prefix,prefix+'-reverse')
    direction = 'forward' if raw.stem==prefix else 'reverse'
    rows = [json.loads(line) for line in raw.read_bytes().splitlines()]
    ids = manifests()
    assert len({row['commit'] for row in rows})==1
    for row in rows:
        assert row['label']==raw.stem and row['overlay']==stage['overlay']
        assert row['variant'] in (*ids,'sbcl') and row['manifest']==ids.get(row['variant'])
        assert row.get('direction',direction)==direction
    return direction,rows


def schedule(rows,arms):
    actual = [(r['rotation'],r['position'],r['arm']) for r in rows]
    expected = list(stage['schedule'](arms,'measure'))
    assert actual==expected
    assert all(r['trial']=='measure' for r in rows)
    assert len({(p,a) for _,p,a in actual})==len(arms)**2
    # Every ordered pair of different deployments occurs exactly once.
    assert len({(a,b) for (_,_,a),(_,j,b) in zip(actual,actual[1:]) if j})==len(arms)*(len(arms)-1)


def native(a,z,count):
    def delta(key):
        if key in z.get('native',{}):
            return (z['native'][key]-a['native'][key])/count
    return {key:delta(key) for key in ['stackPeers','stackResumes','stackServices','stackPublished',
        'stackFaults','stackScans','stackFull','misses','kernelHits','kernelMisses']}


def pairs(records,extra,metrics):
    """All differences are candidate minus reference within the same rotation."""
    comparisons = [('integrated-vm','original-vm'),('integrated-entry','original-entry'),
                   ('integrated-entry','integrated-vm'),(extra,'integrated-entry'),
                   (extra,'integrated-vm'),('integrated-vm','sbcl'),('integrated-entry','sbcl'),(extra,'sbcl')]
    by = {(r['rotation'],r['arm']):r for r in records}
    rotations = sorted({i for i,_ in by})
    assert len(by)==len(records)
    for arm,ref in comparisons:
        for key in metrics:
            points = [(by[i,arm][key],by[i,ref][key]) for i in rotations]
            diffs = [a-b for a,b in points]
            ratios = [a/b for a,b in points if b]
            yield dict(candidate=arm,reference=ref,key=key,n=len(points),
                       lower=sum(x<0 for x in diffs),equal=diffs.count(0),
                       delta_min=min(diffs),delta_median=median(diffs),delta_max=max(diffs),
                       median_ratio=median(ratios) if len(ratios)==len(points) else None,
                       differences=','.join(str(round(x,9)) for x in diffs))


def table(rows):
    rows = list(rows)
    fields = list(rows[0])
    print(*fields,sep='\t')
    for r in rows:
        assert list(r)==fields
        print(*['NA' if r[k] is None else r[k] for k in fields],sep='\t')


def graph(raw,mode='workers'):
    direction,rows = trials(raw,'graph')
    schedule(rows,impact['arms'])
    builds,records = {},[]
    order = impact['order']
    if direction=='reverse':
        order = order[::-1]
    for row in rows:
        v,arm = row['variant'],row['arm']
        assert arm==('sbcl' if v=='sbcl' else v+'-'+row['engine'])
        assert order[row['build_position']]==v and 0<=row['build_position']<len(order)
        b = row['build']
        assert builds.setdefault(v,b)==b
        assert row['usage']['lifetime_ns']>row['first_ns']>row['ready_ns']>0
        assert row['usage']['cpu_us']>0 and row['usage']['peak_kib']>0
        assert b['usage']['lifetime_ns']>0 and b['usage']['cpu_us']>0
        values = impact['audit']['summarize'](row)
        active,ping = impact['audit']['verify'](row)
        assert [x['op'] for x in row['blocks']]==(['SWEEP','PING'] if row['position']%2 else ['PING','SWEEP'])
        assert active['count']==ping['count']==1
        a,z=active['before'],active['after']
        if v!='sbcl':
            # Producing full component sets exercises a further branch after
            # the initial scalar sweep. No link may occur in the timed block.
            assert row['first']['native']['linked']<=a['native']['linked']==z['native']['linked']==row['closed']['released']
            assert row['ready']['linked']==0
            assert (values['stack']>0)==(row['engine']=='stack')
            if row['engine']=='vm':
                assert values['vm']>0
        records.append(dict(rotation=row['rotation'],position=row['position'],arm=arm,
            **{k:x for k,x in values.items() if not k.startswith(('build_','artifact_'))},
            code_bytes=z.get('native',{}).get('liveBytes'),linked=z.get('native',{}).get('linked'),
            first_links=row['first'].get('native',{}).get('linked'),
            **native(a,z,active['count'])))
    assert set(builds)==set(order)
    if mode=='builds':
        for i,v in enumerate(order):
            b=builds[v]
            yield dict(position=i,variant=v,artifact=b['artifact'],artifact_bytes=b['size'],
                build_ms=b['usage']['lifetime_ns']/1e6,build_cpu_ms=b['usage']['cpu_us']/1e3,
                peak_mib=b['usage']['peak_kib']/1024,compile_ms=b['compile_us']/1e3 if v=='sbcl' else None,
                eval_ms=b['evaluate_ns']/1e6 if v!='sbcl' else None,save_ms=b['save_ns']/1e6 if v!='sbcl' else None)
    elif mode=='pairs':
        yield from pairs(records,'integrated-stack',['first_ms','block_ms','cpu_ms','ping_ms','peak_mib'])
    else:
        assert mode=='workers'
        yield from records


if __name__=='__main__':
    table(graph(Path(sys.argv[1]),*sys.argv[2:]))
