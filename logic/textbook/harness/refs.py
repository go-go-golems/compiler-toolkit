# refs.py: every reference from one chapter to another (§N.k, Section N.k, Chapter N, Exercise/Figure/Interactive N.k), with the title of what it points at.
import os; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import re,os
R=os.path.join(ROOT,'chapters',''); T={}; F={}; M={}
for n in range(1,21):
    p=f'{R}{n}.md'
    if not os.path.exists(p): continue
    M[n]=open(p).read(); T[str(n)]=re.search(r'^# (.*)$',M[n],re.M)[1]
    for m in re.finditer(r'^## (\d+\.\d+) (.*)$',M[n],re.M): T[m[1]]=m[2]
    for m in re.finditer(r'\*\*((?:Figure|Interactive|Check|Exercise) \d+\.\d+)\.\*\*\s*([^\n]{0,70})',M[n]): F[m[1]]=m[2]
for n,t in M.items():
    t=re.sub(r'^```[\s\S]*?^```$','',t,flags=re.M); print(f'\n=== chapter {n}: {T[str(n)]}')
    for m in re.finditer(r'(?:§§?|Sections? )(\d+\.\d+)|((?:Figure|Interactive|Exercise|Check) \d+\.\d+)(?!\d|\.\*\*)|Chapters? (\d+)',t):
        k=m[1] or m[2] or m[3]; s=max(0,m.start()-110); ctx=re.sub(r'\s+',' ',t[s:m.end()+90]).strip()
        same=k.split(' ')[-1].split('.')[0]==str(n); title=T.get(k) or F.get(k)
        if title is None: print(f'  MISSING {k}: …{ctx}…')
        elif not same or m[1]: print(f'  {k} [{title}]: …{ctx}…')
