"""Inspect disjoint self costs and selected inclusive edges from two completed runs."""
from pathlib import Path
import runpy
s = Path(__file__).resolve().parent
day = s.parents[1]
costs = runpy.run_path(str(next((day.parent/'11').glob('CTK-JS-023--*/scripts/07-cost.py'))))['costs']
baseline = next(day.glob('CTK-JS-030--*/scripts/work/react-ssr6.so')).with_suffix('')
for b in [baseline, s/'work/intrinsic']:
    a, n, c = costs(str(b))
    print(b.name, sum(a.values()), b.with_suffix('.so').stat().st_size)
    print('enumeration', sum(v for (i,j),v in c.items() if j in ('SSREnumerate','ForInEnumerate')))
    for (i,j),v in c.most_common():
        if j in ('CollectGarbage','SortedDictionaryEntries','OwnPropertyKeys','ForInEnumerate','SSREnumerate') or (i in ('SSREnumerate','ForInEnumerate') and j=='AddElement'):
            print(i,j,n[i,j],v,sep='\t')
    for k in ['OwnPropertyKeys','SSREnumerate','ForInEnumerate','CollectGarbage','AddElement','SortedDictionaryEntries']:
        print('self',k,a[k],sep='\t')
import hashlib
print('policy','calls','unique','Ir','bytes','output','assembly sha256',sep='\t')
for policy in ['intrinsic','tjs','separate','extended']:
    b=s/'work'/policy
    sites=b.with_suffix('.sites').read_text().splitlines()
    asm=b.with_suffix('.s').read_bytes()
    counts=b.with_suffix('.counts')
    if counts.exists():
        ir=counts.read_text().splitlines()[0].split()[1]
    else:
        assert asm==(s/'work/intrinsic.s').read_bytes()
        ir='same assembly as intrinsic'
    print(policy,len(sites),len(set(sites)),ir,b.with_suffix('.so').stat().st_size,b.with_suffix('.actual').read_text().strip(),hashlib.sha256(asm).hexdigest(),sep='\t')
left=costs(str(s/'work/intrinsic'))[0]
right=costs(str(s/'work/extended'))[0]
for k in sorted(left.keys()|right.keys()):
    if left[k]!=right[k]: print('self-delta',k,left[k],right[k],right[k]-left[k],sep='\t')
