"""Re-use the verified saved request service, including its two-command protocol."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import runpy
import shutil
import sys

here = Path(__file__).resolve().parent
previous = here.parents[1] / 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
service = runpy.run_path(str(previous/'50-drive.py'))
events = service['events']
policies = ('ordinary','stack')


def check(row):
    service['verify'](row)
    report, = (b for b in row['blocks'] if b['command']=='REPORT')
    before, after = report['before']['native'], report['after']['native']
    diff = {k:v-before[k] for k,v in after.items() if type(v) is int}
    assert diff['stackFaults']==0
    if row['policy']=='ordinary':
        assert diff['stackRuns']==0
    if row['trial']=='check':
        profile = report['after']['profile']
        print('PATH',row['policy'],row['closed']['linked'],'code',after['liveBytes'],profile['plans'],
              'plans',profile['words'],'words',diff,flush=True)
        for k,z in sorted(profile['stops'].items()):
            a = report['before']['profile']['stops'].get(k,{})
            if z['visits']>a.get('visits',0):
                print('STOP',k,{field:value-a.get(field,0) for field,value in z.items()})
    return report,diff


def run(pinned,trial,label='probe',commit='working-tree'):
    assert trial in ('check','measure')
    with TemporaryDirectory(prefix='ctk-compact-') as tmp:
        image = Path(tmp)/'image'
        events['prepare'](image,pinned)
        build = events['observe'](image,'build',-1,0,'check',label,commit,service['producer'])
        events['verify_row'](build)
        if trial=='measure':
            service['emit'](build)
        # Preserve PERF-07's four paired process rotations and the same
        # per-worker counts. Each option occupies each position twice.
        for i in range(4 if trial=='measure' else 1):
            for pos,policy in enumerate(policies[::1 if i%2==0 else -1]):
                with TemporaryDirectory(dir=tmp) as holder:
                    root = Path(holder)/'system'
                    shutil.copytree(image,root)

                    def inputs():
                        assert sha256((root/'app.core').read_bytes()).hexdigest()==build['image']
                        for path,digest in events['inputs'].items():
                            if path!='pins':
                                assert sha256((root/'event-report'/path).read_bytes()).hexdigest()==digest

                    inputs()
                    packet = service['consumer'](root,'entry',trial,pos,here/'06-service.mjs',[policy])
                    inputs()
                    row = dict(engine='entry',trial=trial,label=label,commit=commit,source=build['source'],
                               inputs=build['inputs'],image=build['image'],rotation=i,position=pos,policy=policy,**packet)
                    check(row)
                    if trial=='measure':
                        service['emit'](row)


if __name__=='__main__':
    run(Path(sys.argv[1]),*sys.argv[2:])
