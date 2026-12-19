"""CL-022. One source and one saved artifact per implementation per rotation.
Use the existing CL-016 worker, CL-015 SBCL protocol and calibration method.
No command-line arguments requests one unclocked correctness cycle.
"""
from pathlib import Path
import runpy
from statistics import median
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
shared = runpy.run_path(str(here.parents[2]/'15/CTK-CL-016--general-common-lisp-native-compilation/scripts/41-measure.py'))
build, worker, emit, calibrated = (shared[k] for k in ('build','worker','emit','calibrated'))
check, pilot = shared['CHECK'], shared['PILOT']
source = here/'03-workload.lisp'
# Match CL-016's 256 items. Add one and sqrt(256) to distinguish
# single-iteration startup from a growing loop for the same calculation.
width = shared['WIDTH']
engines = ['vm','ordinary','combined','entry','baseline','sbcl']
tasks = [('inline', n) for n in (1,16,width)]
tasks += [(name,width) for name in ['numeric','triangular','simplex','raster','promote','store']]


def expected(name,n):
    if name in ('numeric','inline'):
        return n*(2*n*n+1)//3
    if name in ('triangular','store'):
        return n*(n-1)//2
    if name=='simplex':
        return n*(n-1)*(n-2)//6
    if name=='raster':
        return sum(i+n*((3*i)//5) for i in range(n))
    if name=='promote':
        return n
    raise ValueError(name)


def observe(engine,name,n,result):
    count = result['count']
    if engine not in ('vm','sbcl'):
        native = result['counters']
        optimized = engine!='ordinary'
        if name in ('triangular','inline','simplex','raster') and optimized:
            assert native['kernelHits']==native['invocations']==native['regions']==count, (name,native)
        if name=='promote' and optimized:
            assert native['kernelMisses']==count and native['kernelHits']==0, native
        if name=='store' or (name!='numeric' and not optimized):
            assert native['kernelHits']==native['kernelMisses']==0, (name,native)
        if name=='numeric':
            # One previously specialized callee per iteration. The outer
            # loop itself cannot fold a call to an arbitrary definition.
            assert native['kernelHits']==n*count and native['invocations']>n*count, native
    if check:
        print('CHECK',engine,name,n,count,result['checksum'],result.get('counters',{}),flush=True)


def execute(engine,artifact,r,observe,workload,profile=False):
    source, tasks, expected = workload
    with worker(engine,'program',artifact,r,profile,source,expected) as (meta,send):
        emit(meta,'load',**send('LOAD'))
        emit(meta,'loaded',**send('COLLECT'))
        if profile:
            return
        ping = median(send('PING')['wall_us'] for _ in range(3))
        emit(meta,'ping',wall_us=ping)
        # Keep the first use fixed so through-first costs are comparable.
        # Alternate the remaining workload order to reveal warm order effects.
        order = [tasks[0], *(tasks[1:] if r%2==0 else reversed(tasks[1:]))]
        for i,(name,n) in enumerate(order):
            op = name.upper()+'-BATCH'
            first = send(op,n,1)
            observe(engine,name,n,first)
            emit(meta,'first',name=name,position=i,**first)
            if check:
                continue
            warm = send(op,n,1)
            row = calibrated(send,op,n,ping,warm)
            observe(engine,name,n,row)
            emit(meta,'steady',name=name,position=i,**row)
        emit(meta,'retained',**send('COLLECT'))


def run(engines,profiles,observe,workload=(source,tasks,expected)):
    program = workload[0]
    for r in range(1 if check or pilot else len(engines)):
        with TemporaryDirectory(prefix='ctk-cl22-') as tmp:
            order = ['vm','sbcl'] if r%2==0 else ['sbcl','vm']
            files = {e:build(e,Path(tmp),r,source=program) for e in order}
            for engine in engines[r:]+engines[:r]:
                execute(engine,files['sbcl' if engine=='sbcl' else 'vm'],r,observe,workload)
    if not check:
        with TemporaryDirectory(prefix='ctk-cl22-profile-') as tmp:
            artifact = build('vm',Path(tmp),0,True,program)
            for engine in profiles:
                execute(engine,artifact,0,observe,workload,True)


if __name__ == '__main__':
    run(engines,['ordinary','combined','baseline'],observe)
