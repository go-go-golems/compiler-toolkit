"""Report matched profile changes and the Lisp GC share for the warm batches."""
from pathlib import Path
import runpy
from statistics import median
import sys

here = Path(__file__).resolve().parent
base = here.parents[1] / 'CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts'
audit = runpy.run_path(str(base / '08-summary.py'))['audit']


def allocation(rows):
    for engine in ('vm', 'helper', 'stack', 'sbcl'):
        batches = [r for r in rows if r.get('phase') == 'steady' and r['engine'] == engine
                   and r['name'] == 'allocate' and r['n'] == 16]

        def total(column):
            return sum(r[column] for r in batches)

        print('allocate-16',engine,total('count'),total('allocated_bytes'),total('gc_count'),
              total('gc_cpu_us'),total('cpu_us'),round(100 * total('gc_cpu_us') / total('cpu_us'), 4),
              [round(r['wall_us']/r['count'],4) for r in batches if r['gc_count'] == 0],sep='\t')


def report(path, reference):
    original = runpy.run_path(str(base / '07-calls.py'))
    _, _, _, raw = audit(original, reference)
    print('case','engine','calls','Lisp_bytes','collections','gc_cpu_us','cpu_us','gc_pct','no_gc_us_per_call',sep='\t')
    allocation(raw)
    spec = runpy.run_path(str(here / '24-boundary.py'))
    rotations, measurements, _, raw = audit(spec, path)
    allocation(raw)
    index = {(r['order'],r['engine'],r['name'],r['n']):r for r in raw if r['phase']=='steady'}
    print('depth','leaf','engine','wall_us','min','max','cpu_us','gc_us','bytes','published','invocations',
          'words_in','words_out','primitive_requests',sep='\t')
    for depth in spec['depths']:
        for name in spec['services']:
            for engine in spec['engines']:
                samples = [index[i,engine,name,depth] for i in rotations]

                def per(key):
                    return median(r[key]/r['count'] for r in samples)
                times = [r['wall_us']/r['count'] for r in samples]
                counts = []
                if engine != 'sbcl':
                    for k in ('stackPublished','invocations','wordsIn','wordsOut'):
                        values = [r['counters'][k]/r['count'] for r in samples]
                        value, = set(values)
                        counts.append(value)
                    counts.append(median(r['requests'].get('call', 0)/r['count'] for r in samples))
                print(depth,name,engine,*(round(x,5) for x in (median(times),min(times),max(times),per('cpu_us'),
                      per('gc_cpu_us'),per('allocated_bytes'))),*(counts or ['-']*5),sep='\t')
    print('depth','stack difference','median_us','per_order_wall_us','per_order_cpu_us_minus_Lisp_GC',sep='\t')
    for depth in spec['depths']:
        for a,b in [('inspect','descend'),('fetch','inspect'),('allocate','fetch'),('allocate','descend')]:
            wall, net = [], []
            for i in rotations:
                def sample(leaf):
                    return measurements[i,'stack',leaf,depth]
                def cost(leaf):
                    r = index[i,'stack',leaf,depth]
                    return sample(leaf)['cpu_us'] - r['gc_cpu_us']/r['count']
                wall.append(sample(a)['wall_us'] - sample(b)['wall_us'])
                net.append(cost(a) - cost(b))
            print(depth,a+' minus '+b,round(median(wall),5),
                  *(','.join(f'{v:.5f}' for v in series) for series in (wall,net)),sep='\t')


if __name__ == '__main__':
    report(Path(sys.argv[1]), here.parent/'sources/clperf07-calls.jsonl')
