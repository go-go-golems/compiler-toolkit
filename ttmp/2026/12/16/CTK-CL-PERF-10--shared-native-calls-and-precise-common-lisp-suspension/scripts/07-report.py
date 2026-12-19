"""Recheck every answer and compare process rotations from the two Gate jobs."""
from functools import partial
from math import ceil
from pathlib import Path
from statistics import median
import json
import runpy
import sys

here = Path(__file__).resolve().parent
audit = runpy.run_path(str(here.parents[1] /
    'CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/08-summary.py'))['audit']


def line(*values):
    print(*(round(x,5) if isinstance(x,float) else x for x in values),sep='\t')


def paired(path):
    spec = runpy.run_path(str(here/'05-paired.py'))
    if path.name == 'clperf10-returns.jsonl':
        spec['verify'] = partial(spec['verify'],projects_global=False)
    orders,timing,install,rows = audit(spec,path)
    raw = {(r['order'],r['engine'],r['name'],r['n']):r for r in rows if r['phase']=='steady'}
    line('engine','startup_ms','install_ms','code_bytes','links','maxRSS_MiB')
    for engine in spec['engines']:
        group = [install[i,engine] for i in orders]
        line(engine,*(median(r[k] for r in group) if k in group[0] else '-' for k in
            ['startup_ms','load_ms','code_bytes','links','peak_mib']))
    line('compiler','build_ms','artifact_bytes','cpu_ms','alloc_bytes','process_peak_MiB')
    for engine in ('vm','sbcl'):
        compiler = [r for r in rows if r['role']=='compiler' and r['engine']==engine and r['mode']=='time']
        def compiler_metric(name,phase='build'):
            return median(r[name] for r in compiler if r['phase']==phase)
        line(engine,compiler_metric('wall_us')/1000,compiler_metric('artifact_bytes'),
             compiler_metric('cpu_us')/1000,compiler_metric('allocated_bytes'),compiler_metric('rss_kib','process')/1024)

    line('depth','case','engine','first_us','steady_us','min_us','max_us','cpu_us','allocated_bytes','collections',
         'gc_us','published','invocations','services','peers','resumes','scans')
    for name,n in spec['cases']:
        for engine in spec['engines']:
            group = [raw[i,engine,name,n] for i in orders]
            metrics = [timing[i,engine,name,n] for i in orders]
            wall = [r['wall_us'] for r in metrics]
            calls = sum(r['count'] for r in group)
            def per(field):
                return sum(r[field] for r in group)/calls
            def counter(field):
                return sum(r['counters'][field] for r in group)/calls if engine!='sbcl' else '-'
            line(n,name,engine,median(r['first_us'] for r in metrics),median(wall),min(wall),max(wall),
                 median(r['cpu_us'] for r in metrics),per('allocated_bytes'),sum(r['gc_count'] for r in group),
                 per('gc_cpu_us'),*(counter(k) for k in ['stackPublished','invocations','stackServices','stackPeers',
                                                         'stackResumes','stackScans']))
    line('increase','depth','median_us','min_us','max_us','increment_per_caller_us')
    for n in spec['depths']:
        for a,b in [('inspect','descend'),('fetch','inspect'),('allocate','fetch'),('peer','inspect'),
                    ('dynamic','peer'),('expose','descend')]:
            def contrast(i,d):
                return timing[i,'stack',a,d]['wall_us']-timing[i,'stack',b,d]['wall_us']
            direct = [contrast(i,n) for i in orders]
            delta = [contrast(i,n)-contrast(i,0) for i in orders]
            line(a+'-'+b,n,median(direct),min(direct),max(direct),median(delta)/n if n else '-')


    # Same load-only crossover as the PERF-04 reader. Ignore initial
    # worker startup and first answer. Price installation of the full file.
    line('case','depth','control','order','install_delta_ms','steady_saving_us','crossover_calls')
    for name,n in spec['cases']:
        for other in ('vm','helper','sbcl'):
            for i in orders:
                delay = install[i,'stack']['load_ms'] - install[i,other]['load_ms']
                saving = timing[i,other,name,n]['wall_us'] - timing[i,'stack',name,n]['wall_us']
                line(name,n,other,i,delay,saving,ceil(max(0,delay)*1000/saving) if saving>0 else 'never')


def service(path):
    spec = runpy.run_path(str(here/'06-app.py'))
    worker = runpy.run_path(str(here.parents[1] /
        'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/51-summary.py'))['worker']
    build,*samples = (json.loads(w) for w in path.read_text().splitlines())
    spec['events']['verify_row'](build)
    plans = spec['policies']
    assert [(r['rotation'],r['position'],r['policy']) for r in samples] == [
        (i,j,p) for i in range(4) for j,p in enumerate(plans[::1 if i%2==0 else -1])]
    observations,workers = {},[]
    line('order','policy','replies','wall_us','cpu_us','p99_us','linked','code','peak_MiB','collections',
         'stackRuns','stackCalls','stackPublished','stackServices','stackPeers','stackResumes')
    for row in samples:
        for k in ('commit','label','inputs','source','image'):
            assert row[k]==build[k]
        report,delta = spec['check'](row)
        workers.append((row['policy'],worker(row,report)))
        duration = report['elapsed_ns']/1000/report['verified']
        observations[row['rotation'],row['policy']] = duration
        x,y = report['before'],report['after']
        cpu = sum(y['cpu'][k]-x['cpu'][k] for k in ('user','system'))/report['verified']
        line(row['rotation'],row['policy'],report['verified'],duration,cpu,
             sorted(report['latency_ns'])[99*report['verified']//100-1]/1000,
             y['native']['linked'],y['native']['liveBytes'],row['lifetime']['peak_rss_kib']/1024,
             y['heap']['collections']-x['heap']['collections'],
             *(delta[k]/report['verified'] for k in ['stackRuns','stackCalls','stackPublished','stackServices',
                                                       'stackPeers','stackResumes']))
    for p in plans:
        line(p,'median_wall_us',median(observations[i,p] for i in range(4)))
    diff = [observations[i,'stack']-observations[i,'ordinary'] for i in range(4)]
    line('stack-ordinary','paired_median_us',median(diff),'orders',*diff)
    fields = ['median_us','p95_us','p99_us','marked','marked_median_us','unmarked_median_us',
              'marked_in_slowest_ten','marked_pct_time','allocations_per_request','instructions_per_request',
              'calls_per_request','invokes_per_request','words_in_per_request','words_out_per_request']
    line('policy','order',*fields)
    for policy,metrics in workers:
        line(policy,metrics['rotation'],*(metrics[field] for field in fields))


if __name__=='__main__':
    for arg in sys.argv[1:]:
        path = Path(arg)
        if 'returns' in path.stem:
            paired(path)
        else:
            service(path)
