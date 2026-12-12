from pathlib import Path
import json,csv,sys
from collections import Counter
root=Path(__file__).resolve().parents[1]
src=root/'sources'
for k in sys.argv[1:]:
    names=['Row','pushStartGenericElement','pushAttribute','renderElement','retryNode','flushSubtree'] if k=='react-ssr' else ['pp.readWord1','pp.readWord','pp.next','pp.nextToken','pp.skipSpace','pp.finishToken','visit']
    with (src/(k+'.summary.txt')).open('w') as out:
        def log(*args): print(*args,file=out)
        for fn in names:
            doc=json.loads((src/(fn+'.json')).read_text())['value']
            rows=doc['sites']
            matched=[r for r in rows if r['mid'] or r['tjs']]
            assert matched and doc['fn']==fn
            log(fn,len(rows),'selected sites,',len(matched),'with CTK ops,',doc['graphs'],'graphs')
            log('V8',Counter(r['feedback'] for r in rows))
            for layer in ('tjs','turbo'):
                ops=Counter()
                for r in rows: ops.update(r[layer])
                if ops: log(layer,ops)
        if not (root/'scripts/pinned'/(k+'1.cg')).exists(): continue
        def table(kind):
            with (src/(k+'.'+kind+'.tsv')).open() as f: return list(csv.reader(f,delimiter='\t'))[1:]
        counts={r[0]:float(r[-1]) for r in table('self')}
        log('Total Ir',round(sum(counts.values()),1))
        for group in ['EvacuateImageSlot CollectGarbage EvacuateSlot','ForInEnumerate OwnPropertyKeys SortedDictionaryEntries ForInNext','StringAdd Flatten SubString StringCharCodeAt','GenericStrictEqual StringEqual','CallFunction Construct','AllocateWords AllocateJSArray AllocateJSObjectFromMap','AddElement FastElementStore GrowFastElements','GetProperty UpdateLoadIC LoadICMiss JSGetKeyed JSSetKeyed','RegExpMatchAt']:
            log(group,round(sum(counts.get(i,0) for i in group.split()),1))
        log('JS by entry suffix',[(s,round(sum(v for f,v in counts.items() if f.endswith(s)),1)) for s in ('#direct','#call')])
        calls=Counter()
        for a,b,_,_,n,_ in table('edges'): calls[b]+=float(n)
        log('Most frequent callees',calls.most_common(30))
