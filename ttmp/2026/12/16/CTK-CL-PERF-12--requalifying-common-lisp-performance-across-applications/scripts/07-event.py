"""Compare complete event responses across installed releases, with a fixed initial random state."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter_ns
import json
import runpy
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
stage = runpy.run_path(str(here/'05-stage.py'))
service = runpy.run_path(str(stage['old']/'50-drive.py'))
events = service['events']
library = stage['day']/'CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts'
held = (library/'05-heldout.txt').read_bytes()
held_reply = b'((("api" 3 1 2 404 400) ("zeta" 2 1 1 400 400)) (2 6))\n'
choices = ('original-vm','integrated-vm','original-entry','integrated-entry','integrated-hit','sbcl')
# PERF-08 closure spans, PERF-10's first successful peer and one page of stack.
spans = {'/cl-ppcre/repetition-closures.lisp':[32487,7582],'/cl-ppcre/convert.lisp':[3986]}
budget = 65536 // 8


def active(row):
    block, = (b for b in row['blocks'] if b['command']=='REPORT')
    return block


def check(row):
    reply = held_reply if row['changed'] else service['answer']
    service['verify_blocks'](row,reply)
    assert [b['command'] for b in row['blocks']]==list(service['blocks'](row['position']))
    if row['engine']=='sbcl':
        assert row['ready']=={'version':service['sbcl'],'asdf':service['asdf']}
        return
    assert len(row['manifest'])==len(row['image'])==64
    details,end = row['details'],row['closed']
    assert end['linked']==end['released'] and end['liveBytes']==0
    assert details['seed']==0
    if row['action'] in ('plain','entry'):
        assert not details['accepted'] and 'observation' not in details
        return
    assert details['observation']['image']==row['image'] and details['observation']['calls']>0
    if row['action']=='train':
        return
    keys = details['keys']
    assert keys and sorted(keys)==sorted(details['accepted'])
    assert len(keys)==row['ready']['selected']>end['linked']==len(row['ready']['groups'])>0
    assert end['linked']==row['ready']['installed']
    assert all(k.startswith(row['image']+':') for k in keys)
    assert set(spans).issubset(row['ready']['groups'])
    if row['action'] in ('publish','hit','replace'):
        store = details['store']
        # A full store never evicts an existing deployment implicitly.
        links = end['linked']
        hits = links if row['action']=='hit' else 0
        saved = links if row['action']=='publish' else 0
        build = row['manifest']+('-edit' if row['action']=='replace' else '')
        assert store==dict(build=build,capacity=store['capacity'],hits=hits,absent=links-hits,
                           invalid=0,published=saved,skipped=links-hits-saved),store
    if not row['changed']:
        block = active(row)
        start,stop = (block[p]['native'] for p in ('before','after'))
        for k in ('fast','stackRuns','stackPeers','stackServices','stackResumes'):
            assert stop[k]>start[k],(k,stop,start)


def execute(pinned,trial,direction,label='check',commit='working-tree'):
    assert trial in ('measure','check','reference') and direction in ('forward','reverse')
    measured = trial=='measure'
    with TemporaryDirectory(prefix='ctk-integrated-events-') as tmp:
        work = Path(tmp)
        ref = work/'reference'
        if trial!='check':
            events['prepare'](ref,pinned)
            for changed in (True,False):
                (ref/'event-report/events.txt').write_bytes(held if changed else
                    (events['app']/'events.txt').read_bytes())
                answer = subprocess.check_output(['node',str(stage['old']/'50-reference.mjs'),str(ref)])
                assert answer==b'REPORT '+(held_reply if changed else service['answer']),answer
            if trial=='reference':
                print('SBCL',answer.decode().strip(),held_reply.decode().strip())
                return
        packages = stage['install'](work,[stage['old']/'50-ctk.mjs',here/'07-service.mjs'])
        common = dict(overlay=stage['overlay'],label=label,commit=commit,direction=direction)
        sources = {}
        order = list(packages)
        for pos,variant in enumerate(order if direction=='forward' else order[::-1]):
            root = work/('data-'+variant)
            events['prepare'](root,pinned)
            distribution = packages[variant]
            producer = events['observe'](root,'build',-1,pos,trial,label,commit,distribution['producer'])
            events['verify_row'](producer)
            assert sha256((root/'app.core').read_bytes()).hexdigest()==producer['image']
            sources[variant] = root,producer
            if measured:
                service['emit'](dict(**common,arm='build',variant=variant,producer=producer,manifest=distribution['manifest']))
            else:
                print('BUILD',variant,distribution['manifest'],producer['image'],flush=True)
        cache = work/'products'
        cache.mkdir(mode=0o700)
        saved,capacity = None,None

        def one(arm,i=-1,j=0,alternate=False):
            nonlocal saved
            variant,action = arm.split('-') if arm!='sbcl' else ('sbcl','reference')
            engine = ('sbcl' if variant=='sbcl' else 'vm' if action in ('plain','train','vm') else
                      'entry' if action=='entry' else 'group')
            if action=='vm':
                action='plain'
            # Exclude PING and REPORT repetition from the setup controls. Retain
            # elapsed process time for training, sizing and publishing the store.
            kind = trial if i>=0 else 'check'
            image,manifest,feedback = None,None,None
            with TemporaryDirectory(dir=work) as fresh:
                root = Path(fresh)/'worker'
                if variant=='sbcl':
                    shutil.copytree(ref,root)
                    driver,args = stage['old']/'50-ctk.mjs',[]
                else:
                    original,producer = sources[variant]
                    distribution = packages[variant]
                    manifest = distribution['manifest']
                    shutil.copytree(original,root)
                    image = producer['image']
                    driver,args = distribution['root']/'07-service.mjs',[action]
                    spec = dict(build=manifest+('-edit' if action=='replace' else ''),seed=0,
                                spans=spans,words=budget,directory=str(cache))
                    if action in ('publish','hit','replace'):
                        spec['capacity']=capacity
                    if action in ('size','publish','hit','replace'):
                        (root/'observations.bin').write_bytes(saved)
                        feedback=sha256(saved).hexdigest()
                    (root/'policy.json').write_text(json.dumps(spec))
                if alternate:
                    (root/'event-report/events.txt').write_bytes(held)
                def inspect():
                    if image is not None:
                        assert sha256((root/'app.core').read_bytes()).hexdigest()==image
                    for name,digest in events['inputs'].items():
                        if name!='pins':
                            if name=='events.txt' and alternate:
                                digest=sha256(held).hexdigest()
                            assert sha256((root/'event-report'/name).read_bytes()).hexdigest()==digest
                inspect()
                if measured:
                    start = perf_counter_ns()
                packet=service['consumer'](root,engine,kind,j,driver,args,held_reply if alternate else service['answer'])
                lifetime = perf_counter_ns()-start if measured else None
                inspect()
                details = json.loads((root/'identity.json').read_bytes()) if image else None
                if action=='train':
                    saved=(root/'observations.bin').read_bytes()
                    feedback=sha256(saved).hexdigest()
                row=dict(**common,arm=arm,variant=variant,action=action,engine=engine,trial=kind,
                         image=image,manifest=manifest,feedback=feedback,details=details,
                         changed=alternate,rotation=i,position=j,process_ns=lifetime,**packet)
                check(row)
                if measured:
                    service['emit'](row)
                else:
                    baseline,end = (active(row)[k].get('native',{}) for k in ('before','after'))
                    print('VERIFY',arm,'changed' if alternate else 'original',feedback,row['closed'],
                          {k:end.get(k,0)-baseline.get(k,0) for k in ('fast','invocations','stackRuns',
                            'stackPeers','stackResumes','stackPublished')},(details or {}).get('store'),flush=True)
                return row

        train=one('integrated-train')
        sized=one('integrated-size')
        count=sized['closed']['linked']
        capacity=active(sized)['after']['native']['bytes']+sha256().digest_size*count
        one('integrated-publish')
        assert sum(f.stat().st_size for f in cache.glob('*.window'))==capacity
        def products():
            return {f.name:sha256(f.read_bytes()).hexdigest() for f in cache.glob('*.window')}
        original_products=products()
        assert len(original_products)==count
        one('integrated-hit',alternate=True)
        for i,j,arm in stage['schedule'](choices,trial):
            if arm!='sbcl' or measured:
                one(arm,i,j)
        one('integrated-replace')
        assert products()==original_products
        if not measured:
            print('PROFILE',train['details']['observation'],len(saved),'bytes','store',count,capacity,flush=True)


if __name__=='__main__':
    execute(Path(sys.argv[1]),*sys.argv[2:])
