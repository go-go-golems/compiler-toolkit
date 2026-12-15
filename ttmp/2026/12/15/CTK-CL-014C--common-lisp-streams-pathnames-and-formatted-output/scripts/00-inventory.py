"""Audit source coverage in the CTK-CL-006 table. Does not execute Lisp."""
from pathlib import Path
from collections import Counter
from sys import argv

rows = [line.split('\t') for line in Path(argv[1]).read_text().splitlines()[1:]]
chapters = ['streams', 'pathnames', 'files', 'reader', 'printer']
origin = ['original', 'generated-or-unlocated', 'unverified-literal']
counts = Counter((row[1], row[3]) for row in rows if row[1] in chapters)
assert sum(counts.values()) == 4176
print('chapter', 'registrations', *origin, sep='\t')
for c in chapters:
    ns = [counts[c, o] for o in origin]
    print(c, sum(ns), *ns, sep='\t')
