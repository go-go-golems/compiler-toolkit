"""Reduce Gate's --json reports to item/job lineage and intervening ticket paths.
Requires the Git object store of the submitting worktrees. The committed
projection and manifests can be replayed without the original store.
"""
from pathlib import Path
from subprocess import check_output
import json
import sys

def git(*args):
    return check_output(['git', *args], text=True).splitlines()

sources = Path(__file__).resolve().parents[1] / 'sources'
requests = {}
for path in sys.argv[1:]:
    for record in json.loads(Path(path).read_text()):
        meta = record['view']
        brief = [{k:r[k] for k in ['family','arch','job','via','outcome']} for r in record['ledger']]
        requests[meta['id']] = dict(tree=meta['tree'],items=brief)
changes = []
for a,b in [('r8598','r8755'),('r8598','r8856'),('r8755','r8856'),('r9282','r9286')]:
    files = git('diff','--name-only',requests[a]['tree'],requests[b]['tree'],'--','ttmp/')
    changes.append(dict(before=a, after=b, files=files))
    print(a,b,len(files),'changed paths in ticket directories')
for name,row in requests.items():
    print(name,row['tree'],len(row['items']),'items')
for key,record in [('r9282','01-conditions.mjs'),('r9286','01-conditions.mjs')]:
    tree = requests[key]['tree']
    paths = [p for p in git('ls-tree','-r','--name-only',tree,'ttmp/2026/12/16/') if 'CTK-CL-021--' in p and p.endswith('/scripts/'+record)]
    path, = paths
    print(key, git('rev-parse',tree+':'+path)[0],path)
for path in git('ls-tree','-r','--name-only', requests['r9282']['tree'],'ttmp/2026/12/16/'):
    if 'CTK-CL-021--' in path and path.endswith('gate/62-diagnostics.ts'):
        manifest = check_output(['git','show',requests['r9282']['tree']+':'+path])
        assert manifest == check_output(['git','show',requests['r9286']['tree']+':'+path])
        (sources/'01-diagnostics.ts').write_bytes(manifest)
(sources/'01-jobs.json').write_text(json.dumps(dict(requests=requests,changes=changes),indent=1)+'\n')
