"""A complete graph sweep, one reply. The per-vertex oracle is still mandatory in every worker."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import runpy
import sys

here = Path(__file__).resolve().parent
stage = runpy.run_path(str(here/'05-stage.py'))
audit = runpy.run_path(str(here/'03-read.py'))
impl = audit['driver']
arms = ('original-vm','integrated-vm','original-entry','integrated-entry','integrated-stack','sbcl')
order = ('original','integrated','sbcl')


def execute(trial,reverse,label='check',commit='working-tree'):
    assert trial in ('measure','check')
    measured = trial=='measure'
    with TemporaryDirectory(prefix='qualification-impact-') as tmp:
        root = Path(tmp)
        packages = stage['install'](root,[here/'02-ctk.mjs'])
        source = {}
        # SBCL has its own x64 correctness run. Test both staged toolkit builds
        # against the closure oracle on each host. Timings include all three.
        assert reverse in ('forward','reverse')
        builds = order if measured else order[:-1]
        if reverse=='reverse':
            builds = builds[::-1]
        for i,variant in enumerate(builds):
            product = root/('data-'+variant)
            product.mkdir()
            driver = [] if variant=='sbcl' else [*impl['base'][:-1],str(packages[variant]['root']/'02-ctk.mjs')]
            build = impl['prepare'](product,'modules',variant=='sbcl',trial,driver)
            manifest = None if variant=='sbcl' else packages[variant]['manifest']
            source[variant] = product,driver,build,manifest,i
        for rotation,position,arm in stage['schedule'](arms,trial):
            if arm=='sbcl' and not measured:
                continue
            variant,engine = arm.split('-') if arm!='sbcl' else ('sbcl','sbcl')
            product,driver,build,manifest,i = source[variant]
            path = product/('impact.fasl' if engine=='sbcl' else 'impact.core')
            assert sha256(path.read_bytes()).hexdigest()==build['artifact']
            data = impl['serve'](product,'modules',trial,engine,position,driver=driver)
            assert sha256(path.read_bytes()).hexdigest()==build['artifact']
            row = dict(name='modules',trial=trial,engine=engine,label=label,commit=commit,
                       inputs=impl['expected']['modules']['identity'],build=build,build_position=i,
                       rotation=rotation,position=position,arm=arm,variant=variant,manifest=manifest,
                       overlay=stage['overlay'],**data)
            active,_ = audit['verify'](row)
            if measured:
                impl['emit'](row)
            else:
                after = active['after'].get('native',{})
                before = active['before'].get('native',{})
                print('QUALIFY',arm,manifest,build['artifact'],row['identities']['sha256'],
                      row['inputs']['sweep'],row['closed'],
                      {k:after.get(k,0)-before.get(k,0) for k in
                       ['entries','invocations','regions','fast','misses','stackRuns','stackPeers','stackResumes']},
                      flush=True)


if __name__=='__main__':
    execute(*sys.argv[1:])
