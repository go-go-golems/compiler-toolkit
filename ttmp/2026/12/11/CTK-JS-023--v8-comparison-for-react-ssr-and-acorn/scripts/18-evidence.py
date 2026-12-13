"""Compact evidence from the diagnostic run and each V8 archive."""
import gzip, json
from pathlib import Path
s = Path(__file__).resolve().parent
w, out = s/'pinned', s.parent/'sources'
claims, hits = {}, {}
with (out/'acorn-before.txt').open('w') as b, (out/'dictionary.tsv').open('w') as d:
    print('cell function path key fields slots epoch sfi handler failures'.replace(' ', '\t'), file=d)
    for line in (w/'before.txt').read_text().splitlines():
        a = line.split()
        if a[0] == 'claim':
            claims[a[1]] = a[2:4]
            if a[1] in ('472','4490','4564','4605','4623','4635'):
                print(line, file=b)
        if a[0] == 'dictionary':
            hits[a[1]] = a[2:]
        if a[0] == 'rejected':
            print(a[1], *claims[a[1]], *hits[a[1]], a[2], sep='\t', file=d)
        if a[0] == 'bailout':
            print(line, file=b)
with (out/'mismatch.txt').open('w') as f:
    for name in ['pp.fullCharCodeAtPos','pp$9.eat']:
        v = w/('cap-acorn-parse-probe-'+name)/'v'
        print(name, file=f)
        for i,line in enumerate(gzip.open(v/'v8.log.gz','rt',errors='replace'),1):
            if line.startswith('feedback-vector') and 'SharedFunctionInfo '+name+'>' in line:
                print('v8.log',i, *[x.strip() for x in line.split('\\n') if 'slot #' in x],file=f)
        for i,line in enumerate(gzip.open(v/'stdout.log.gz','rt',errors='replace'),1):
            if 'JSFunction '+name+' ' in line and ('deoptimizing' in line or 'completed compiling' in line):
                print('stdout',i,line.strip().split(' - took')[0],file=f)
        for path in sorted((v/'turbo').glob('*.gz'), key=lambda p:int(p.name.split('-')[-1].split('.')[0])):
            data = json.load(gzip.open(path))
            print(path.name, 'inlinings', data['inlinings'], file=f)
            graph = [p for p in data['phases'] if p['type']=='graph'][-1]
            for node in graph['data']['nodes']:
                if node['label'].startswith('CheckMaps') or any(x in node['label'] for x in ['JSFunction pp.next ', 'JSFunction pp.fullCharCodeAt ']):
                    print(path.name,graph['name'],node['id'],node['label'],node['sourcePosition'],file=f)
