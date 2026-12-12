"""Site and execution counts from ign training, including unknown slots."""
from pathlib import Path
import json
from collections import Counter
root=Path(__file__).resolve().parents[1]
for k in ['react-ssr','acorn-parse']:
    fs=json.loads((root/'scripts/pinned'/(k+'.json')).read_text())['functions']
    with (root/'sources'/(k+'.training.tsv')).open('w') as out:
        print('function\tkind\tmonoSites\tpolySites\tmegaSites\tunknownSites\tmonoHits\tpolyHits\tmegaHits\tunknownHits',file=out)
        stats=Counter()
        for fn,f in fs.items():
            for s in f['slots'].values():
                kind=s['kind']
                if kind not in ('load','store','keyed-load','keyed-store','call','construct','define'): continue
                n=len(s.get('targets',s.get('receivers',[])))
                i=2 if s.get('megamorphic') else 3 if not n else 0 if n==1 else 1
                for name in ('ALL',fn):
                    stats[name,kind,i]+=1
                    stats[name,kind,i+4]+=s['count']
        for fn,kind in sorted({(f,k) for f,k,i in stats}):
            print(fn,kind,*(stats[fn,kind,i] for i in range(8)),sep='\t',file=out)
