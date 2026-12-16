"""Update the union of distinct observed names. Run at the repository root.
Never infer release support or coverage on another architecture from this union.
"""
from collections import Counter
from pathlib import Path
import json
import runpy

out = Path(__file__).resolve().parents[1] / 'sources'
old = runpy.run_path('ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/42-evidence.py')
registry = {r['name']:r for r in old['table'](old['inventory'])}
prior = set().union(*(set(old['paired'](p)) for p in old['history']))
for prefix in ('30','35','36','37'):
    prior.update(old['paired'](old['out'] / (prefix+'-results.tsv')))
assert len(registry)==21829 and len(prior)==15040

def results(path, copies):
    observations = {}
    counts = Counter()
    for row in (out / path).read_text().splitlines():
        if not row.startswith('RESULT\t'):
            continue
        _,name,chapter,comparison,source,outcome,detail,expected,actual = row.split('\t')
        assert name in registry and registry[name]['chapter']==chapter, name
        assert outcome=='match' and json.loads(expected)==json.loads(actual),(name,detail)
        fields = (chapter,comparison,source,expected)
        assert observations.setdefault(name,fields)==fields,name
        counts[name]+=1
    assert observations and set(counts.values())=={copies},counts
    return observations

def write(env='39c-results.txt'):
    # Environment results are recorded twice for checks off/on, construction
    # has the two backends in both modes. Aggregate by test name once.
    platform, files = results(env,2), results('50-results.txt',4)
    assert len(platform)==209 and all(r[0]=='environment' for r in platform.values())
    assert not (platform.keys() & files.keys()) and Counter(t[0] for t in files.values()) == {
        'system-construction':77, 'files':10,
    }
    current = {**platform,**files}
    union = prior | current.keys()
    assert union <= registry.keys()
    groups = (prior, current.keys() & prior, current.keys() - prior,
              union, registry.keys()-union, registry.keys())
    counts = [Counter(registry[k]['chapter'] for k in group) for group in groups]
    rows = ['chapter\tthrough-015\trepeated\tnew\tobserved\tremaining\tregistered']
    for chapter in sorted(counts[-1]):
        rows.append('\t'.join([chapter] + [str(g[chapter]) for g in counts]))
    rows.append('total\t'+'\t'.join(str(len(g)) for g in groups))
    (out / '51-coverage.tsv').write_text('\n'.join(rows)+'\n')
    table = ['id\tchapter\tcomparison\tsite\trelation\tpacket']
    for name,(chapter,source,path,packet) in current.items():
        table.append('\t'.join((name,chapter,source,path,'prior' if name in prior else 'new',packet)))
    (out / '51-packets.tsv').write_text('\n'.join(table)+'\n')
    print(rows[-1])
    print('Oracle dispositions',Counter(r[1] for r in current.values()))
    return union

if __name__=='__main__':
    import sys
    observed = write(*sys.argv[1:])
    print('Remaining files', [n for n,r in registry.items() if n not in observed and r['chapter']=='files'])
