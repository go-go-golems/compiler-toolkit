"""Classify the local cl/io-catalog log. Commit the reviewed table and its hash, never the raw forms."""
from pathlib import Path
from collections import Counter
from typing import NamedTuple
import re,sys,json
R=NamedTuple("R",[(key,str) for key in "id chapter origin file mentions tags printed raw prev".split()])
rows=[]
for line in Path(sys.argv[1]).read_text().splitlines():
    if not line.startswith("CATALOG\t"):continue
    pieces=line.split("\t")[1:]
    pieces[6:8]=[json.loads(x) for x in pieces[6:8]]
    rows.append(R(*pieces))
assert len(rows)==4176
orig=[r for r in rows if r.origin=='original']


# The host path literals in the reviewed cohort are names in the archive's
# sandbox, logical CLTEST/CLTESTROOT names and directory syntax error cases.
# The SBCL registrar refuses names without source, even if listed here.
statuses={line.split('\t')[0]:line.split('\t')[2] for line in Path('ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv').read_text().splitlines()[1:]}
def classify(r):
    if statuses[r.id] != 'pending': return statuses[r.id]
    if r.origin!='original': return r.origin
    if 'LOOP' in r.tags.split(): return 'CL-014D-loop'
    if re.search('UNIVERSE|CHECK-TYPE-ERROR|CHECK-TYPE-PREDICATE|CHECK-PREDICATE',r.printed): return 'harness-universe'
    if 'RANDOM' in r.printed: return 'randomized-harness'
    if re.search(r'MAKE-PRINT-(?:LEVEL-|LENGTH-)?STRUCT',r.printed): return 'CL-014D-structures'
    if 'FIND-CLASS' in r.printed: return 'CL-015-classes'
    if 'COMPILE' in r.tags.split(): return 'compiler-api'
    if r.id.startswith('MAKE-PATHNAME-ERROR-ABSOLUTE-'): return 'absolute-directory-error'
    if r.id.startswith('MAKE-PATHNAME-ERROR-RELATIVE-'): return 'directory-traversal-error'
    assert not re.search(r'\(\s*(run-program\b|compile-file\b|load\s|require\b|ed\s)|#\.',r.raw.replace("\"#.'~S\"", ''),re.I),r.id
    return 'execute'

output = Path(__file__).with_name('40-reviewed.tsv')
results = [(r.id, classify(r)) for r in rows]
assert all(classify(r)=='execute' for r in orig if r.prev=='prior')
output.write_text("id\treview\n"+''.join(k+'\t'+v+'\n' for k,v in results))
print(Counter(v for _,v in results))
