"""Freeze the source dependency data. This is a manifest extractor for a specific source tree."""
from pathlib import Path
from subprocess import check_output
from hashlib import sha256
from posixpath import dirname, join, normpath
import re
import json

out = Path(__file__).resolve().parents[1] / 'sources'
prefix = 'apps/common-lisp/src/'
commit = check_output(['git','rev-parse','e544e74^{commit}'],text=True).strip()
modules = check_output(['git','ls-tree','--name-only','-r',commit,'--',prefix],text=True).splitlines()
files = sorted(s[len(prefix):] for s in modules if s.endswith('.ts'))
index = {name:i for i,name in enumerate(files)}
pattern = re.compile(r"^(?:import|export) .*? from '(\.[^']+\.ts)';?\s*$")
edges = set()
declarations = 0
for filename in files:
    text = check_output(['git','show',commit+':'+prefix+filename],text=True)
    for n,line in enumerate(text.splitlines(),1):
        if not re.search(r"""\bfrom\s+['"]\.""",line):continue
        match = pattern.fullmatch(line)
        assert match,(filename,n,line)
        target = normpath(join(dirname(filename),match[1]))
        edges.add((index[filename],index[target]))
        declarations += 1
data = dict(revision=commit,prefix=prefix,names=files,declarations=declarations,edges=sorted(edges))
# The source names are part of identity. The workload consumes the integer projection.
result = json.dumps(data,indent=1,sort_keys=True)+'\n'
print(commit,len(files),'files',declarations,'declarations',len(edges),'distinct edges',sha256(result.encode()).hexdigest())
(out/'00-modules.json').write_text(result)
