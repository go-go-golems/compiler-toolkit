"""Derive a file from the VM workload. Time policies in other workers with all counters removed."""
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory
import base64
import gzip
import hashlib
import json
import runpy
import shutil
import sys

here = Path(__file__).resolve().parent
baseline = here.parents[1]/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
service = runpy.run_path(str(baseline/'50-drive.py'))
events = service['events']
worker = here/'01-service.mjs'
policies = ('vm','entry','selected','both')


def requests(row):
    block, = [b for b in row['blocks'] if b['command']=='REPORT']
    return block


def check_counts(row):
    service['verify'](row)
    for b in row['blocks']:
        a,z = b['before'],b['after']
        p = z['profile']
        rows = p['rows']
        assert p['programs']>0
        assert p['vm']==sum(r['vm'] for r in rows)==z['instructions']-a['instructions']
        assert p['services']==sum(r['services'] for r in rows)==z['native']['regions']-a['native']['regions']
        assert p['entries']==sum(r['entries'] for r in rows)
        assert p['host']==sum(p['outside'].values())+sum(sum(r['host'].values()) for r in rows)
        assert p['entries']+p['host']==z['calls']-a['calls'],(row['engine'],p['entries'],p['host'],z['calls']-a['calls'])
        actual = Counter()
        for r in rows:
            assert sum(r['ops'].values())==r['vm']+r['services']
            actual.update({key.split('/')[1]:v for key,v in r['ops'].items() if key.startswith('service/')})
        assert actual==Counter(z['native']['requests'])-Counter(a['native']['requests'])
        if b['command']=='PING':
            assert not rows and not p['outside']
    return requests(row)['after']['profile']


def file_rank(report):
    weights = Counter()
    for r in report['rows']:
        filename = r['span']['file']
        if r['id'] and not filename.startswith('/event-report/'):
            weights[filename]+=r['vm']
    # Deterministic choice, independent of wall times.
    return sorted(weights.items(), key=lambda kv:(-kv[1],kv[0]))


def census(study):
    identity = {}
    programs = None
    for row in study:
        p = check_counts(row)
        if programs is None: programs = p['programs']
        assert programs==p['programs']
        for fn in p['rows']:
            if fn['program'] is None: continue
            key = (fn['program'],fn['id'])
            attr = [fn['name'],fn['span'],fn['root']]
            assert identity.setdefault(key,attr)==attr
    return file_rank(requests(study[0])['after']['profile'])[0][0]


def execute(pinned, trial, label='probe', commit='working-tree', *, sample=False):
    assert trial in ('check','measure')
    choices = ('vm','sample-vm','selected','sample-selected') if sample else policies
    with TemporaryDirectory(prefix='ctk-attribution-') as tmp:
        image = Path(tmp)/'image'
        events['prepare'](image,pinned)
        build = events['observe'](image,'build',-1,0,'check',label,commit,service['producer'])
        events['verify_row'](build)
        def consume(engine,kind,rotation,pos,chosen=None):
            strategy = 'diagnostic' if kind=='trace' else kind
            actual = 'check' if kind=='trace' else trial
            with TemporaryDirectory(dir=tmp) as tmp2:
                root = Path(tmp2)/'system'
                shutil.copytree(image,root)
                def inputs():
                    assert hashlib.sha256((root/'app.core').read_bytes()).hexdigest()==build['image']
                    for path,digest in events['inputs'].items():
                        if path!='pins':
                            assert hashlib.sha256((root/'event-report'/path).read_bytes()).hexdigest()==digest
                inputs()
                args = [strategy.removeprefix('sample-'),chosen or '']
                if strategy.startswith('sample-'):
                    args.append(str(2*service['blocks'](pos).index('REPORT')))
                packet = service['consumer'](root,engine,actual,pos,worker,args)
                inputs()
                row = dict(engine=engine,trial=actual,label=label,commit=commit,source=build['source'],inputs=build['inputs'],
                           image=build['image'],rotation=rotation,position=pos,choice=kind,file=chosen,**packet)
                service['verify'](row)
                return row

        study = [consume(mode,'trace',-1,i) for i,mode in enumerate(('vm','entry','group'))]
        filename = census(study)
        calibration = dict(build=build,study=study,file=filename)
        if trial=='check':
            encoded = json.dumps(calibration,separators=(',',':')).encode()
            print('ATTRIBUTION',hashlib.sha256(encoded).hexdigest(),
                  base64.b64encode(gzip.compress(encoded,mtime=0)).decode(),flush=True)
            for row in study:
                profile = check_counts(row)
                print('COUNTS',row['engine'],{k:v for k,v in profile.items() if k!='rows'}, flush=True)
            print('FILES',file_rank(check_counts(study[0])),flush=True)
        else:
            service['emit'](calibration)
        for order in range(len(choices) if trial=='measure' else 1):
            for pos,offset in enumerate([0,1,3,2]):
                choice = choices[(order+offset)%len(choices)]
                row = consume('vm' if choice.endswith('vm') else 'entry',choice,order,pos,filename)
                b = requests(row)
                assert ('profile' in b['after']) == choice.startswith('sample-')
                if trial=='check':
                    print('PATH',choice,filename,'links',row['closed']['linked'],'dispatches',
                          b['after']['instructions']-b['before']['instructions'],'invocations',
                          b['after']['native']['invocations']-b['before']['native']['invocations'], flush=True)
                else:
                    service['emit'](row)


if __name__=='__main__':
    execute(Path(sys.argv[1]),*sys.argv[2:])
