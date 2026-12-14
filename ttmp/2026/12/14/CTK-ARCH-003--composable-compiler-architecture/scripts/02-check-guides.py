"""Run from the repository root with Python 3 and PyYAML to check the seven ticket documents."""
from pathlib import Path
import re
import json
import yaml

root = Path.cwd()
parent = Path(__file__).resolve().parents[1]
tickets = ["CTK-ARCH-003","CTK-CORE-001","CTK-COMPILER-001","CTK-MID-002","CTK-RUNTIME-001","CTK-LANG-001","CTK-LAB-002"]
checks = {'paths':0, 'links':0, 'relations':0, 'diagrams_and_examples':0, 'open_tasks':0}
def verify_path(p, key):
    assert p.exists(), p
    checks[key] += 1

for key in tickets:
    directory, = parent.parent.glob(key+'--*')
    design, = (directory/'design-doc').glob('01-*.md')
    log, = (directory/'log').glob('01-*.md')
    for file in [directory/'index.md', design, log, *(directory/'reference').glob('*.md')]:
        doc=file.read_text()
        _, front, body = doc.split('---\n', 2)
        meta = yaml.safe_load(front)
        assert meta['Ticket']==key and meta['Summary'] and meta['WhenToUse']
        assert '<!--' not in body and '\u00a7' not in body
        for rel in meta['RelatedFiles']:
            verify_path(root / rel['Path'].removeprefix('repo://'),'relations')
        for relative in re.findall(r'\]\(([^)]+)\)',body):
            verify_path(file.parent / relative,'links')
        for source in re.findall(r'`((?:packages|apps|tools|\.gate.d|ttmp)/[\w./-]+)`',body):
            verify_path(root / source,'paths')
        if file==design:
            fences=re.findall(r'^```(.*)$',body,flags=re.M)
            assert len(fences)%2==0 and 'text' in fences[::2]
            assert not any(fences[1::2])
            checks['diagrams_and_examples']+=len(fences)//2
            assert '### Later' in body
            print(key,len(body.split()),'body words',len(fences)//2,'blocks')
    todo=(directory/'tasks.md').read_text().count('- [ ]')
    assert (todo or '- [x]' in (directory/'tasks.md').read_text()) and (directory/'changelog.md').exists()
    checks['open_tasks']+=todo

observations=json.loads((parent/'sources/inspection.json').read_text())
left,right=observations['indistinguishable']
assert left['seen']==right['seen'] and [left['afterEdit'],right['afterEdit']]==[2,1]
assert observations['late']['stale']
for sample, counts in zip(observations['real'],[(9,5),(7,6)]):
    assert not any(node['runs'] or node['summary'] for node in sample['cold'])
    assert (len(sample['cold']),sum(node['runs'] for node in sample['after']))==counts
alias=json.loads(next(parent.parent.glob('CTK-CORE-001--*/sources/alias.json')).read_text())
assert not alias['sameValue'] and alias['sharedPayload']
assert alias['sourceAfterMutation']['meta']==[]
assert alias['sourceAfterMutation']['attr']==alias['sourceAfterReplacement']!=alias['copyAfterReplacement']
print(checks)
