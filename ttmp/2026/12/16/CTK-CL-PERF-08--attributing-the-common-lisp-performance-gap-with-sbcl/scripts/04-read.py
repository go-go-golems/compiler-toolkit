"""One sampled leaf per observation. Aggregate within a worker before comparing orders."""
from collections import Counter
from pathlib import Path
from statistics import median
import runpy
import sys

here = Path(__file__).resolve().parent
base = runpy.run_path(str(here/'02-read.py'))
checks = base['service']
policies = ('vm','sample-vm','selected','sample-selected')


def compare(path):
    build, workers = base['read'](path)
    base['audit'](build,[])
    expected = [(i,k,policies[(i+j)%len(policies)]) for i in range(len(policies)) for k,j in enumerate([0,1,3,2])]
    assert [(w['rotation'],w['position'],w['choice']) for w in workers] == expected
    metrics = {}
    for row in workers:
        checks['verify'](row)
        for k in ['label','commit','image','inputs','source']:
            assert row[k]==build['build'][k]
        label = row['choice']
        choice = label.removeprefix('sample-')
        assert row['file']==build['file']
        assert row['engine']==('vm' if choice=='vm' else 'entry')
        block = base['requests'](row)
        sample = block['after'].get('profile')
        assert all('profile' not in x['before'] for x in row['blocks'])
        assert all('profile' not in x['after'] for x in row['blocks'] if x!=block)
        data = base['metrics'](row)
        metrics[label,row['rotation']] = data
        if choice==label:
            assert sample is None
            continue
        assert sample['us'] > 0 and sample['n'] == sum(x[-1] for x in sample['rows']) > 0
        data['sample_count'] = sample['n']
        data['window_ms'] = sample['us']/1000
        leaves,files,around=Counter(),Counter(),Counter()
        for source,name,line,action,n in sample['rows']:
            assert n>0
            files[source or name or '(unlabelled)'] += n
            leaves[(source or '-')+'#'+(name or '?')+'@'+str(line)] += n
            around[action or '(no machine frame)'] += n
        for kind,counter in [('leaf',leaves),('file',files),('near',around)]:
            assert sum(counter.values()) == sample['n']
            for key,n in counter.items():
                data[kind+' '+key] = 100*n/sample['n']
    return metrics


def table(stats):
    print('base','metric','median','min','max','rotation0','rotation1','rotation2','rotation3',sep='\t')
    for policy in ('vm','selected'):
        controls = [stats[policy,i] for i in range(len(policies))]
        observed = [stats['sample-'+policy,i] for i in range(len(policies))]
        for a,b in zip(controls,observed):
            for k in ['dispatch','calls','invocations','services','words_in','words_out','links','live_bytes','allocations']:
                assert a[k]==b[k],(policy,k,a[k],b[k])
        def show(name, values):
            print(policy,name,median(values),min(values),max(values),*values,sep='\t')
        for key in ['block_ms','cpu_ms','p50_us','p99_us']:
            show('plain '+key,[s[key] for s in controls])
            show('sample '+key,[s[key] for s in observed])
            show('added '+key,[b[key]-a[key] for a,b in zip(controls,observed)])
        for key in ['sample_count','window_ms']:
            show(key,[s[key] for s in observed])
        for tag in ['file ','leaf ','near ']:
            keys = {k for d in observed for k in d if k.startswith(tag)}
            rows = [(k,[d.get(k,0) for d in observed]) for k in keys]
            for k,values in sorted(rows,key=lambda row:(-median(row[1]),row[0])):
                show(k,values)


if __name__=='__main__':
    table(compare(Path(sys.argv[1])))
