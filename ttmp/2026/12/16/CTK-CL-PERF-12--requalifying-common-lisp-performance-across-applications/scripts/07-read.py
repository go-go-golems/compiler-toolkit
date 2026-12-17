"""Bind the event campaign to the two staged distributions, feedback and exact report answers."""
from hashlib import sha256
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
event = runpy.run_path(str(here/'07-event.py'))
common = runpy.run_path(str(here/'06-read.py'))
worker = runpy.run_path(str(event['stage']['old']/'51-summary.py'))['worker']


def measurements(row):
    active = event['active'](row)
    ping, = (b for b in row['blocks'] if b['command']=='PING')
    a,z = active['before'],active['after']
    report = worker(row,active)
    n = report['n']
    report_ms = active['elapsed_ns']/1e6
    launch_ms = row['launch_to_ready_ns']/1e6
    whole = row['process_ns']/1e6
    assert whole >= launch_ms+report_ms+ping['elapsed_ns']/1e6
    assert launch_ms>0 and row['lifetime']['cpu_us']>0 and report['peak_mib']>0
    def diff(key):
        if 'native' in z:
            return (z['native'][key]-a['native'][key])/n
    return dict(arm=row['arm'],**report,ready_ms=launch_ms,
        report_ms=report_ms,block_ms=report_ms/n,ping_ms=ping['elapsed_ns']/1e6/n,
        cpu_ms=report['block_cpu_us']/1e3/n,ready_plus_block_ms=launch_ms+report_ms,
        process_ms=whole,process_cpu_ms=row['lifetime']['cpu_us']/1e3,
        hits=(row['details'] or {}).get('store',{}).get('hits'),
        services=diff('regions'),entries=diff('entries'),fast=diff('fast'),stack=diff('stackRuns'),
        **common['native'](a,z,n))


def events(raw,mode='workers'):
    direction,rows = common['trials'](raw,'events')
    # Two separate producers, four preparation/control workers, the
    # balanced matrix, then a fifth worker with a different deployment id.
    builds,training,timed,revision = rows[:2],rows[2:6],rows[6:-1],rows[-1]
    setup = [*training,revision]
    assert [r['arm'] for r in setup]==['integrated-'+s for s in ['train','size','publish','hit','replace']]
    assert [r['changed'] for r in setup]==[False,False,False,True,False]
    assert all(r['trial']=='check' and r['rotation']==-1 for r in setup)
    assert not any(r['changed'] for r in timed)
    order = common['variants']
    assert tuple(b['variant'] for b in builds)==(order if direction=='forward' else order[::-1])
    common['schedule'](timed,event['choices'])
    products,producers = {},[]
    for i,r in enumerate(builds):
        assert r['arm']=='build'
        producer = products[r['variant']] = r['producer']
        assert producer['engine']=='build' and producer['trial']=='measure'
        assert producer['label']==raw.stem and producer['commit']==r['commit'] and producer['position']==i
        event['events']['verify_row'](producer)
        phases = {p['phase']:p for p in producer['phases']}
        producers.append(dict(variant=r['variant'],position=i,image=producer['image'],
            image_bytes=phases['save']['result'],build_ms=producer['wall_us']/1e3,
            phase_cpu_ms=sum(p['cpu_us'] for p in phases.values())/1e3,
            cold_ms=phases['cold']['wall_us']/1e3,warm_ms=phases['warm']['wall_us']/1e3,
            save_ms=phases['save']['wall_us']/1e3,
            peak_mib=max(p['peakKiB'] for p in phases.values())/1024))
    trained,sized,published,changed,_=setup
    counts = trained['details']['observation']
    reference = sized['details']
    keys = reference['keys']
    assert len(set(keys))==len(keys)
    cap = event['active'](sized)['after']['native']['bytes']+sha256().digest_size*sized['closed']['linked']
    for r in [*setup,*timed]:
        event['check'](r)
        assert r['process_ns']>0
        variant = r['variant']
        if variant=='sbcl':
            assert r['engine']=='sbcl' and r['action']=='reference'
            assert r['details'] is None and r['image'] is None and r['feedback'] is None
            continue
        expected = r['action'] if r['action']!='plain' else 'vm'
        assert r['arm']==variant+'-'+expected
        assert r['image']==products[variant]['image'] and r['ready']['version']==products[variant]['version']
        detail = r['details']
        assert detail['build']==r['manifest']+('-edit' if r is revision else '')
        assert r['closed']['linked']==event['active'](r)['after']['native']['linked']
        if r['action'] in ('plain','entry'):
            assert r['feedback'] is None and 'store' not in detail and r['ready']['installed']==0
            assert r['engine']==expected
        else:
            assert r['feedback']==trained['feedback'] and len(r['feedback'])==64
            assert detail['observation']==counts
            if r is trained:
                assert r['engine']=='vm' and r['closed']['linked']==0
                continue
            assert r['engine']=='group' and detail['keys']==keys
            assert r['ready']==sized['ready'] and r['closed']==sized['closed']
            if r is not sized:
                assert detail['store']['capacity']==cap
    records = [measurements(r) for r in timed]
    if mode=='builds':
        yield from producers
    elif mode=='setup':
        for r in setup:
            details=r['details']
            store=details.get('store',{})
            yield dict(action=r['action'],changed=r['changed'],process_ms=r['process_ns']/1e6,
                peak_mib=r['lifetime']['peak_rss_kib']/1024,selected=r['ready']['selected'],
                calls=counts['calls'],programs=counts['programs'],feedback=r['feedback'],
                linked=r['closed']['linked'],released=r['closed']['released'],
                **{k:store.get(k) for k in ('capacity','hits','absent','invalid','published','skipped')})
    elif mode=='pairs':
        yield from common['pairs'](records,'integrated-hit',
            ['ready_ms','block_ms','cpu_ms','ready_plus_block_ms','ping_ms','peak_mib','p99_us'])
    else:
        assert mode=='workers'
        yield from records


if __name__=='__main__':
    common['table'](events(Path(sys.argv[1]),*sys.argv[2:]))
