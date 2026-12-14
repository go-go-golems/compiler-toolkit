"""Check document paths and compare numerical claims with retained observations."""
import json
from pathlib import Path
import re
import yaml
ticket = Path(__file__).resolve().parents[1]
guide = next((ticket/'design-doc').glob('01-*.md'))
links = 0
for path in [ticket/'index.md', guide, next((ticket/'log').glob('01-*.md'))]:
    parts = path.read_text().split('---\n',2)
    assert yaml.safe_load(parts[1])['Ticket']=='CTK-ARCH-002'
    body = parts[2]
    assert body.count('```')%2 == 0 and '<!--' not in body
    for target in re.findall(r'\]\(([^)]+)\)', body):
        assert (path.parent / target).exists(), target
        links += 1
    for target in re.findall(r'`((?:packages|apps|tools|\.gate.d)/[\w./-]+)`',body):
        assert Path(target).exists(),target
        links += 1
def data(name):
    return json.loads((ticket/'sources'/(name+'.json')).read_text())
deps = data('workspaces')['dependencies']
apps = [v for k,v in deps.items() if k.startswith("apps/")]
assert (len(deps),len(apps),sum(map(len,deps.values()))) == (25,18,62)
assert apps.count(['packages/toolkit'])==7
q = data('policy')['query']
assert all(x['reference']==x['observed'] and x['observed']['work']==10 for x in q)
assert sum(sum(r['fresh'].values()) for r in q)==24
assert sum(q[-1]['shared'].values())==13
assert [sum(r['executed'] for r in data('prefix') if r['keep']==k) for k in (0,'all')]==[31,23]
for phase in ('before','after'):
    r=data('lexer')[phase]
    assert r['stock']['tokens']==r['split']['tokens']
routes=data('routes')
assert routes[0]['pixels']==routes[4]['pixels']==[54,63,72,99,108,117,144,153,162]
assert [r['preparedValues'] for r in routes if 'preparedValues' in r]==[266,266,225,225]
assert [r['runs']['mid'] for r in routes]==[0,1,1,1,1,1]
print('Checked',links,'links and repository references, 3 document headers and 5 data files.')
