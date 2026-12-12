"""Summarize the two metrics independently. Run without arguments."""
import gzip, json, re, runpy
from pathlib import Path
from collections import Counter
s = Path(__file__).resolve().parent
w = s/'work'
out = s.parent/'sources'
old = next((s.parents[2]/'11').glob('CTK-JS-023--*/scripts'))
costs = runpy.run_path(str(old/'07-cost.py'))['costs']
names = json.loads((w/'sample/react-ssr200.so.names.json').read_text())
cycles, samples = Counter(), Counter()
for line in (w/'sample/samples.txt').read_text().splitlines():
    period, ip, sym, dso = line.split(maxsplit=3)
    name = re.sub(r'__ctkw_f(\d+)',lambda m:names[int(m[1])],sym)
    cycles[name] += int(period)
    samples[name] += 1
a,b,c = costs(str(w/'react-ssr6'))
x,y,z = costs(str(w/'equality/react-ssr6'))
roots = ['ForInEnumerate','GenericStrictEqual','ArrayPrototypePush','RegExpMatchAt']
with (out/'hotspots.tsv').open('w') as f:
    def row(*args): print(*args,sep='\t',file=f)
    row('symbol','samples','period','% cycles (200 renders)','self Ir (6 renders)')
    row('total',samples.total(),cycles.total(),100,a.total())
    for k,n in cycles.most_common(): row(k,samples[k],n,round(100*n/cycles.total(),3),a[k])
    row('entry','caller','calls','inclusive Ir','equality experiment calls','experiment inclusive Ir')
    def incoming(edges,name): return sum(n for (i,j),n in edges.items() if j==name)
    for name in roots:
        # Summing incoming inclusive edges requires no recursive or nested roots.
        todo,seen=[name],set()
        while todo:
            k=todo.pop()
            for i,j in b:
                if i==k and j not in seen:
                    seen.add(j)
                    todo.append(j)
        assert seen.isdisjoint(roots)
        row(name,'all',*(incoming(t,name) for t in (b,c,y,z)))
        for (i,j),n in c.most_common():
            if j==name: row(j,i,b[i,j],n,y[i,j],z[i,j])
    row('total Ir',a.total(),x.total())
    for name in ['GenericStrictEqual','StringEqual']:
        row('self Ir',name,a[name],x[name])
    row('GenericStrictEqual -> StringEqual',b['GenericStrictEqual','StringEqual'],y['GenericStrictEqual','StringEqual'])
    row('training strict_eq','operand classes','observations')
    for k,v in json.loads((old/'pinned/react-ssr.json').read_text())['functions'].items():
        if k.split('#')[0] in ['pushStartInstance','renderElement','pushAttribute','getChildFormatContext']:
            counts=Counter()
            for slot in v['slots'].values():
                if slot['op']=='strict_eq': counts[','.join(slot['operands'])]+=slot['count']
            for kind,n in counts.items(): row(k,kind,n)
cap=w/'getChildFormatContext'
with (out/'switch.txt').open('w') as f:
    p=json.load(gzip.open(cap/'c/stages.json.gz'))
    for stage in p['stages']:
        if stage['fn'].startswith('getChildFormatContext#'):
            for op in stage['ops']:
                if op.get('site') in [stage['fn']+'@8',stage['fn']+'@10']:
                    print(stage['name'],op['site'],op['label'],file=f)
    graph=json.load(gzip.open(next((cap/'v/turbo').glob('*.gz'))))
    phase=[p for p in graph['phases'] if p['type']=='graph'][-1]
    labels={n['id']:n['label'] for n in phase['data']['nodes']}
    for i,label in labels.items():
        if label in ['Word64Equal','CheckInternalizedString']:
            args=[e['source'] for e in phase['data']['edges'] if e['target']==i and e['type']=='value']
            print(phase['name'],i,label,[(k,labels[k]) for k in args],file=f)
    # Capture the two call instructions and their separate inclusive records.
    lines=(w/'pc.cg').read_text().splitlines()
    for i,l in enumerate(lines):
        if l.startswith('calls=') and lines[i+1].split()[0] in ['0x13117d','0x131199']:
            print(*(v.rstrip() for v in lines[i-2:i+5]),sep='\n',file=f)
