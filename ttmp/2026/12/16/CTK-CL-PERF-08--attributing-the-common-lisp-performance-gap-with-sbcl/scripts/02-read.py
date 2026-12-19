"""Read checked work observations and audit the crossover. Time belongs only to the uninstrumented workers."""
import argparse
import base64
from collections import Counter
import gzip
import hashlib
import json
from pathlib import Path
import runpy
from statistics import median

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'01-drive.py'))
service = driver['service']
requests = driver['requests']
policies = driver['policies']


def read(path):
    if path.suffix=='.jsonl':
        records=[json.loads(line) for line in path.read_text().splitlines()]
        return records[0],records[1:]
    lines=path.read_text().splitlines()
    assert lines[0].endswith('its items passed')
    prefix='    | ATTRIBUTION '
    row,=[s[len(prefix):] for s in lines if s.startswith(prefix)]
    digest, packed=row.split()
    body=gzip.decompress(base64.b64decode(packed,validate=True))
    assert hashlib.sha256(body).hexdigest()==digest
    return json.loads(body),[]


def audit(data,workers):
    build, study, filename = data['build'], data['study'], data['file']
    service['events']['verify_row'](build)
    assert [s['engine'] for s in study]==['vm','entry','group']
    assert filename==driver['census'](study)
    for row in [*study,*workers]:
        for k in ['source','image','inputs','label','commit']:
            assert row[k]==build[k],k
    if not workers:return
    order=[(i,pos,policies[(i+offset)%len(policies)]) for i in range(len(policies))
           for pos,offset in enumerate([0,1,3,2])]
    assert [(row['rotation'],row['position'],row['choice']) for row in workers]==order
    for row in workers:
        assert row['trial']=='measure' and row['file']==filename
        assert row['engine']==('vm' if row['choice']=='vm' else 'entry')
        assert 'profile' not in requests(row)['after']
        service['verify'](row)


def work(data):
    for row in data['study']:
        b=requests(row)
        p=b['after']['profile']
        print('SUMMARY',row['engine'],row['ready']['version'],b['verified'],row['image'],
              'vm',p['vm'],'services',p['services'],'host calls',p['host'],'frames',p['entries'],
              'programs',p['programs'],'active functions',len(p['rows']),'unowned',sum(p['outside'].values()))
        for path,total in driver['file_rank'](p):
            print('LIBRARY',row['engine'],path,total)
        for key in ['ops','direct','host']:
            count=Counter()
            for r in p['rows']:count.update(r[key])
            if key=='host':count.update(p['outside'])
            for k,v in count.most_common():print(key.upper(),row['engine'],k,v)
        for r in sorted(p['rows'],key=lambda r:-(r['vm']+r['services'])):
            print('FUNCTION',row['engine'],r['program'],r['id'],r['span']['file'],r['span']['start'],
                  r['name'] or '-',r['entries'],r['vm'],r['services'],sum(r['host'].values()))


def metrics(row):
    b=requests(row)
    x,y=b['before'],b['after']
    n=b['verified']
    sample=sorted(b['latency_ns'])
    def delta(k):return (y['native'][k]-x['native'][k])/n
    return dict(rotation=row['rotation'],position=row['position'],choice=row['choice'],
        p50_us=median(sample)/1000,p95_us=sample[(95*n+99)//100-1]/1000,
        p99_us=sample[(99*n+99)//100-1]/1000,max_us=max(sample)/1000,block_ms=b['elapsed_ns']/1e6,
        req_s=n*1e9/b['elapsed_ns'],cpu_ms=sum(y['cpu'][k]-x['cpu'][k] for k in ('user','system'))/1000,
        dispatch=(y['instructions']-x['instructions'])/n,calls=(y['calls']-x['calls'])/n,
        invocations=delta('invocations'),services=delta('regions'),words_in=delta('wordsIn'),words_out=delta('wordsOut'),
        links=y['native']['linked'],live_bytes=y['native']['liveBytes'],
        allocations=y['heap']['allocations']-x['heap']['allocations'],collections=y['heap']['collections']-x['heap']['collections'],
        lifetime_peak_mib=row['lifetime']['peak_rss_kib']/1024)


def display(rows,pairs):
    assert rows
    if not pairs:
        print(*rows[0],sep='\t')
        for r in rows: print(*r.values(),sep='\t')
        return
    print('candidate','reference','metric','reference_median','candidate_median','paired_delta','low','high','negative','n',sep='\t')
    for goal,base in [('entry','vm'),('selected','vm'),('both','entry'),('both','vm')]:
        groups={p:{r['rotation']:r for r in rows if r['choice']==p} for p in (goal,base)}
        assert groups[goal].keys()==groups[base].keys()
        for key in list(rows[0])[3:]:
            a,b=([groups[k][i][key] for i in sorted(groups[k])] for k in [base,goal])
            diff=[y-x for x,y in zip(a,b)]
            print(goal,base,key,median(a),median(b),median(diff),min(diff),max(diff),
                  sum(d<0 for d in diff),len(diff),sep='\t')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('file',type=Path)
    p.add_argument('--work',action='store_true')
    p.add_argument('--pairs',action='store_true')
    args=p.parse_args()
    first,workers=read(args.file)
    audit(first,workers)
    if args.work:work(first)
    else:display([metrics(w) for w in workers],args.pairs)
