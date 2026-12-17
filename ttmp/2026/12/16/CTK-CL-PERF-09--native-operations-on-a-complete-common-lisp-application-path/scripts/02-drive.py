"""Compare operation selection inside a fixed set of real service functions."""
from collections import Counter
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import runpy
import shutil
import sys

here = Path(__file__).resolve().parent
prior = here.parents[1]/'CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts'
protocol = runpy.run_path(str(prior/'01-drive.py'))
service, events = protocol['service'], protocol['events']
report = protocol['requests']
indexed = ('SCHAR','SVREF')
relations = ('CHAR=', 'CHAR<=', 'CHAR>=', 'CHAR<', 'CHAR>', 'CHAR/=')
tracked = indexed + relations
# Every option appears in each position. The four-way order follows PERF-08.
groups = [(('leader-base','leader-all'),(0,1)), (('vm','base','chars','all'),(0,1,3,2))]


def schedule():
    for names, offsets in groups:
        for rotation in range(len(names)):
            for pos, shift in enumerate(offsets):
                yield names[(rotation+shift)%len(names)],rotation,pos


def select(profile, leaders):
    file = protocol['file_rank'](profile)[0][0]
    chosen = []
    for row in profile['rows']:
        span = row['span']
        reached = span['file']==file if leaders else any(row['direct'].get(k) for k in tracked)
        if row['id'] and reached:
            chosen.append([span['file'],span['start'],row['id']])
    return sorted(chosen)


def summarize(row):
    profile = protocol['check_counts'](row)
    host = Counter(profile['outside'])
    direct = Counter()
    for r in profile['rows']:
        host.update(r['host'])
        direct.update(r['direct'])
    b = report(row)
    first,last = (b[k]['native'] for k in ('before','after'))
    delta = {k:last[k]-first[k] for k in ('invocations','regions','fast','misses','wordsIn','wordsOut')}
    return dict(reports=b['verified'],dispatch=profile['vm'],links=last['linked'],**delta,
                host={op:host[op] for op in tracked},direct={op:direct[op] for op in tracked})


@contextmanager
def cases(pinned,label,commit):
    with TemporaryDirectory(prefix='ctk-guarded-reads-') as tmp:
        image = Path(tmp)/'image'
        events['prepare'](image,pinned)
        build = events['observe'](image,'build',-1,0,'check',label,commit,service['producer'])
        events['verify_row'](build)
        def worker(choice,rotation,position,entries,actual,script='02-service.mjs',*args):
            engine = 'vm' if choice=='vm' else 'entry'
            with TemporaryDirectory(dir=tmp) as private:
                root = Path(private)/'system'
                shutil.copytree(image,root)
                def unchanged():
                    assert sha256((root/'app.core').read_bytes()).hexdigest()==build['image']
                    for k,v in build['inputs'].items():
                        if k!='pins': assert sha256((root/'event-report'/k).read_bytes()).hexdigest()==v
                unchanged()
                packet = service['consumer'](root,engine,actual,position,here/script,
                    [choice,json.dumps(entries,separators=(',',':')),*args])
                unchanged()
                row = dict(engine=engine,trial=actual,label=label,commit=commit,source=build['source'],
                           inputs=build['inputs'],image=build['image'],rotation=rotation,position=position,
                           choice=choice,entries=entries,**packet)
                service['verify'](row)
                return row

        vm = worker('vm',-1,0,[],'check')
        profile = protocol['check_counts'](vm)
        leader,cohort = (select(profile,focus) for focus in (True,False))
        yield worker,build,vm,leader,cohort


def run(pinned,trial,label='check',commit='working-tree'):
    assert trial in ('check','measure')
    with cases(pinned,label,commit) as (worker,build,vm,leader,cohort):
        def entries(choice):
            if choice in ('vm','application'): return []
            return leader if choice.startswith('leader-') else cohort
        if trial=='check':
            rows = [vm] + [worker(k,-1,i,entries(k),'check') for i,k in enumerate(
                ['application','leader-base','leader-all','base','chars','all'])]
            results = {r['choice']:summarize(r) for r in rows}
            print('ADMISSION',json.dumps(dict(leader=leader,cohort=cohort)),flush=True)
            for key,row in results.items():
                print('WORK',key,json.dumps(row,separators=(',',':')),flush=True)
            misses = report(rows[-1])['after']['profile']['guardMisses']
            assert len(misses)==results['all']['misses']
            print('GUARDS',json.dumps(misses,separators=(',',':')),flush=True)
            for ref,change,ops in [('leader-base','leader-all',indexed),('base','chars',relations),('chars','all',indexed)]:
                a,b = results[ref],results[change]
                assert (a['dispatch'],a['links'])==(b['dispatch'],b['links'])
                host_saved = sum(a['host'][op]-b['host'][op] for op in ops)
                assert host_saved==b['fast']-a['fast']==a['regions']-b['regions'],(ref,change,host_saved,a,b)
            return
        service['emit'](dict(build=build,vm=vm,leader=leader,cohort=cohort))
        for choice,rotation,position in schedule():
            measured = worker(choice,rotation,position,entries(choice),'measure')
            assert 'profile' not in report(measured)['after']
            service['emit'](measured)


if __name__=='__main__':
    run(Path(sys.argv[1]),*sys.argv[2:])
