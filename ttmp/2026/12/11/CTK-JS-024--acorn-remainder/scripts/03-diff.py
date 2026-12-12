"""Compare native self instructions and corresponding pre-optimization IR."""
import collections, json, pathlib, re, sys

def load(label):
    base = pathlib.Path(__file__).parent/'work'/('acorn-parse-'+label)
    names = json.loads(base.with_suffix('.names').read_text())
    costs = collections.Counter()
    for line in base.with_suffix('.txt').read_text().splitlines():
        match = re.match(r'\s*([0-9,]+) .*?__ctkw_f(\d+)\b',line)
        if match:
            costs[names[int(match[2])]] += int(match[1].replace(',',''))
    print(label, next(l for l in base.with_suffix('.cg').read_text().splitlines() if l.startswith('totals:')))
    return costs, [dict(json.loads(base.with_suffix('.'+stage).read_text())) for stage in ('tjs','mid')]

data = [load(label) for label in sys.argv[1:]]
keys = set.union(*(set(c) for c,_ in data))
for name in sorted(keys,key=lambda n:data[0][0][n]-data[1][0][n])[:25]:
    print(name,*[c[name] for c,_ in data])
for i,stage in enumerate(('tjs','mid')):
    print(stage)
    keys = set.union(*(set(ir[i]) for _,ir in data))
    for name in sorted(keys,key=lambda n:len(data[0][1][i].get(n,[]))-len(data[1][1][i].get(n,[])))[:12]:
        rows=[ir[i].get(name,[]) for _,ir in data]
        print(name,*map(len,rows), (collections.Counter(rows[1])-collections.Counter(rows[0])).most_common(5))
