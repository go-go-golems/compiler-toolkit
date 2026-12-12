"""Compare native self instructions, visitor calls and pre-optimization IR."""
import collections, json, pathlib, re, sys

def load(label):
    base = pathlib.Path(__file__).parent/'work'/('acorn-parse-'+label)
    names = json.loads(base.with_suffix('.names').read_text())
    costs = collections.Counter()
    for line in base.with_suffix('.txt').read_text().splitlines():
        match = re.match(r'\s*([0-9,]+) .*?\?\?\?:([^\s\x27]+)',line)
        if match:
            name = match[2]
            if name.startswith('__ctkw_f') and name[8:].isdigit():
                name = names[int(name[8:])]
            if name not in names: continue
            costs[name] += int(match[1].replace(',',''))
    cg = base.with_suffix('.cg').read_text()
    print(label, cg.split('totals:')[-1].strip())
    for fn in ['CollectGarbage','EvacuateImageSlot','EvacuateSlot']:
        ident = re.search(r'fn=\((\d+)\) (?:__ctkw_f'+str(names.index(fn))+'|'+fn+r')\b',cg)[1]
        calls = re.findall(r'cfn=\('+ident+r'\).*?\n(?:cfi=.*?\n)?calls=(\d+)',cg)
        print(fn, costs[fn], 'calls',sum(map(int,calls)))
    return costs, [dict(json.loads(base.with_suffix('.'+stage).read_text())) for stage in ('tjs','mid')]

data = [load(label) for label in sys.argv[1:]]
keys = set.union(*(set(c) for c,_ in data))
for name in sorted(keys,key=lambda n:data[0][0][n]-data[1][0][n])[:12]:
    print(name,*[c[name] for c,_ in data])
for i,stage in enumerate(('tjs','mid')):
    print(stage)
    for _,ir in data:
        counts=collections.Counter(v for vs in ir[i].values() for v in vs)
        print(sum(counts.values()), {k:counts[k] for k in ['named_load','named_store','global_load','call_direct','call']})
    keys = set.union(*(set(ir[i]) for _,ir in data))
    for name in (['CollectGarbage','EvacuateImageSlot','pp.readToken#direct'] if i else ['pp.readToken'])+sorted(keys,key=lambda n:len(data[0][1][i].get(n,[]))-len(data[1][1][i].get(n,[])))[:6]:
        rows=[ir[i].get(name,[]) for _,ir in data]
        print(name,*map(len,rows), (collections.Counter(rows[1])-collections.Counter(rows[0])).most_common(5))
