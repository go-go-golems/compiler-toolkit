"""Callgrind 3.22, line positions, Ir only. Sum self separately from inclusive edges."""
from collections import Counter
from pathlib import Path
import json,re,sys
root=Path(__file__).resolve().parents[1]
work=root/'scripts/pinned'
def costs(k):
    b=work/k
    names=json.loads(Path(str(b)+'.so.names.json').read_text())
    ids={}
    self,calls,edges=Counter(),Counter(),Counter()
    pending=None
    for line in b.with_suffix('.cg').read_text().splitlines():
        if line.startswith('totals:'): total=int(line.split()[1])
        m=re.match(r'(c?)fn=\((\d+)\) *(.*)',line)
        if m:
            child,i,n=m.groups()
            if n: ids[i]=re.sub(r'__ctkw_f(\d+)',lambda x:names[int(x[1])],n).split("'")[0]
            if child: callee=ids[i]
            else: caller=ids[i]
        if line.startswith('calls='):
            pending=(caller,callee)
            calls[pending]+=int(line[6:].split()[0])
        if re.match(r'^[*+0-9-]',line):
            ir=int(line.split()[1])
            if pending: edges[pending]+=ir; pending=None
            else: self[caller]+=ir
    assert sum(self.values())==total,(sum(self.values()),total)
    return self,calls,edges
def save(name,header,rows):
    with (root/'sources'/name).open('w') as f:
        print(header,file=f)
        for row in rows: print(*row,sep='\t',file=f)
for k in sys.argv[1:]:
    n=6 if k=='react-ssr' else 2
    a,b,c=costs(k+str(n))
    print(k,n,a.total(),a.most_common(22))
    x,y,z=costs(k+'1')
    print(k,1,x.total())
    def rate(v): return round(v/(n-1),1)
    save(k+'.self.tsv','function\tIr1\tIr'+str(n)+'\tIrPerRepeat',[(i,x[i],a[i],rate(a[i]-x[i])) for i in sorted(a.keys()|x.keys(),key=lambda i:(x[i]-a[i],i))])
    save(k+'.edges.tsv','caller\tcallee\tcalls1\tcalls'+str(n)+'\tcallsPerRepeat\tinclusiveIrPerRepeat',[(i,j,y[i,j],b[i,j],rate(b[i,j]-y[i,j]),rate(c[i,j]-z[i,j])) for i,j in sorted(b.keys()|y.keys(),key=lambda p:(z[p]-c[p],p))])
