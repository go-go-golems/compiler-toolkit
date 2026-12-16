"""Replay equal work in fresh unclocked workers. All checksums remain enabled."""
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory

study = runpy.run_path(str(Path(__file__).with_name('03-paired.py')))['study']
assert study['check']
source = study['source']
# Counts from r10573, program controls' medians. Large repeats use the
# corresponding helper medians. Hold numeric fixed in both matched arms
# so even the control with 2,054 invocations can finish the long series.
fixed = [32768,65536,32768,32,32768,1024,32768,64,32]
large = [262144,262144,262144,32,262144,8192,196608,512,256]
assert len(study['tasks']) == len(fixed) == len(large)


def sample(engine, path, order):
    with study['worker'](engine,'program',path,order,False,source,study['expected']) as (meta, send):
        print('MEMORY',engine,order,'ready',json.dumps(send('PING')['memory']))
        send('LOAD')
        def snapshot(label):
            row = send('COLLECT')
            print('MEMORY',engine,order,label,json.dumps({
                **row['memory'], 'used':row['used_bytes']}),flush=True)
        snapshot('loaded')
        for label, counts in [('fixed',fixed),('large',large)]:
            for (name,n),count in zip(study['tasks'],counts):
                row = send(name.upper()+'-BATCH', n, count)
                if name == 'numeric':
                    c = row['counters']
                    assert c['kernelHits'] == (count*n if engine=='combined' else count)
            snapshot(label)
        # Separate sensitivity control. Same arithmetic, high repetition,
        # single private region in both modes. Only the helper executes the
        # named path, so this last point does not have identical call sites.
        name = 'INLINE' if engine=='combined' else 'NUMERIC'
        row = send(name+'-BATCH',256,262144)
        assert row['counters']['invocations']==262144
        snapshot('private')


with TemporaryDirectory(prefix='cl-helper-memory-') as d:
    path = study['build']('vm',Path(d),0,source=source)
    for i,order in enumerate([('combined','helper'),('helper','combined')]):
        for engine in order:
            sample(engine,path,i)
