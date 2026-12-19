"""Read the calibrated per-vertex and complete service protocols."""
from hashlib import sha256
import json
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'02-drive.py'))
expected = driver['expected']['modules']['identity']
per_vertex_source = 'ce1ce7dfbfce58707317b807a7d489aae363145eea3d11e2437af161765b21a2'


def verify(row,per_vertex=False):
    ref = row['engine']=='sbcl'
    if per_vertex:
        identity = dict(expected,source=per_vertex_source)
        del identity['sweep']
    else:
        identity = expected
    assert row['name']=='modules' and row['inputs']==identity
    first = row['identities']
    assert first==dict(op='FULL',count=identity['count'],sha256=identity['full'])
    assert row['primer']==dict(op='REPORT',count=identity['count'],sha256=identity['report'])
    assert row['build']['size']>0 and len(row['build']['artifact'])==64
    assert row['ready']['version']==row['build']['version']
    if ref:
        assert row['ready']['version']=='2.1.11.debian'
    else:
        end = row['closed']
        assert end['linked']==end['released'] and end['liveBytes']==0
        assert (end['linked']>0)==(row['engine']!='vm')
    active, = (b for b in row['blocks'] if b['op']!='PING')
    ping, = (b for b in row['blocks'] if b['op']=='PING')
    assert active['op']==('REPORT' if per_vertex else 'SWEEP')
    assert len(row['blocks'])==2
    for b in row['blocks']:
        count = b['count']
        assert count>0
        if per_vertex:
            assert count==identity['count'] and b['sha256']==identity['report']
        else:
            assert b['sha256']==sha256((str(identity['sweep'])+'\n').encode()*count).hexdigest()
        if row['trial']!='check':
            assert len(b['latency_ns'])==count and min(b['latency_ns'])>0
            assert b['elapsed_ns']>=sum(b['latency_ns'])
        a,z = b['before'],b['after']
        if not ref:
            assert a['native']['linked']==z['native']['linked']
            assert (z['native']['invocations']>a['native']['invocations'])==(row['engine']!='vm' and b is active)
            if b is ping:
                assert z['instructions']==a['instructions']
    return active,ping


def summarize(row,per_vertex=False):
    active,ping = verify(row,per_vertex)
    a,z = active['before'],active['after']
    count = 1 if per_vertex else active['count']
    def diff(k):
        return (z['native'][k]-a['native'][k])/count if 'native' in z else None
    build = row['build']
    cpu = ((z['cpu']['user']+z['cpu']['system']-a['cpu']['user']-a['cpu']['system']) if 'cpu' in z
           else (z['cpu_us']-a['cpu_us']))
    return dict(engine=row['engine'],artifact_bytes=build['size'],build_ms=build['usage']['lifetime_ns']/1e6,
        build_cpu_ms=build['usage']['cpu_us']/1e3,build_peak_mib=build['usage']['peak_kib']/1024,
        ready_ms=row['ready_ns']/1e6,first_ms=row['first_ns']/1e6,peak_mib=row['usage']['peak_kib']/1024,
        process_ms=row['usage']['lifetime_ns']/1e6,process_cpu_ms=row['usage']['cpu_us']/1e3,
        block_ms=active['elapsed_ns']/1e6/count,ping_ms=ping['elapsed_ns']/1e6/count,
        cpu_ms=cpu/1e3/count,
        vm=(z['instructions']-a['instructions'])/count if 'instructions' in z else None,
        entries=diff('entries'),invocations=diff('invocations'),services=diff('regions'),fast=diff('fast'),
        words_in=diff('wordsIn'),words_out=diff('wordsOut'),stack=diff('stackRuns'),
        allocations=(z['heap']['allocations']-a['heap']['allocations'])/count if 'heap' in z else None,
        consed=(z['consed']-a['consed'])/count if 'consed' in z else None,
        collections=(z.get('heap',z)['collections']-a.get('heap',a)['collections'])/count)


if __name__=='__main__':
    raw = Path(sys.argv[1])
    rows = list(map(json.loads,raw.read_text().splitlines()))
    assert raw.stem in ('clperf12-pilot','clperf12-sweep')
    assert [r['engine'] for r in rows]==['vm','entry','group','sbcl']
    assert len({r['build']['artifact'] for r in rows[:-1]})==1
    for i,row in enumerate(rows):
        assert row['trial']=='pilot' and row['label']==raw.stem
        values = summarize(row,raw.stem=='clperf12-pilot')
        if not i:
            print(*values,sep='\t')
        print(*values.values(),sep='\t')
