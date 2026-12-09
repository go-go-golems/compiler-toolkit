#!/usr/bin/env python3
"""Rename the JavaScript-engine tickets CTK-039..CTK-045 to CTK-JS-001..CTK-JS-007 in the git worktree given (default:
the current directory). The user, 2026-12-08: "call yours CTK-JS-XXX to differentiate" (the numbers CTK-039 to CTK-042
were taken by another workstream's tickets on main and on its branches).

- ticket directories ttmp/YYYY/MM/DD/CTK-0NN--apps-js-… are moved (git mv) to CTK-JS-00N--apps-js-…; only those whose
  slug starts with apps-js (the other workstream's CTK-039 to CTK-042 are not ours);
- every tracked text file has CTK-039..CTK-045 replaced, and the branch names ctk-039/packages, ctk-040/baseline,
  ctk-041/strings-functions renamed, except the corpus programs (apps/js/corpus/*.js: a changed comment would shift
  the source positions their committed listings record) and the listings themselves.
Prints what it changed; commits nothing.
"""
import os, re, subprocess, sys

root = sys.argv[1] if len(sys.argv) > 1 else '.'
os.chdir(root)
MAP = {f'CTK-0{n}': f'CTK-JS-00{i + 1}' for i, n in enumerate(['39', '40', '41', '42', '43', '44', '45'])}
BRANCHES = {'ctk-039/packages': 'ctk-js-001/packages', 'ctk-040/baseline': 'ctk-js-002/baseline',
            'ctk-041/strings-functions': 'ctk-js-003/strings-functions'}
ID = re.compile(r'CTK-0(39|4[0-5])(?![0-9])')

def git(*a):
    return subprocess.run(['git', *a], check=True, capture_output=True, text=True).stdout

moved = 0
for d in sorted({p.split('/')[0:5][-1] and '/'.join(p.split('/')[0:5]) for p in git('ls-files', 'ttmp').splitlines() if re.match(r'ttmp/\d{4}/\d\d/\d\d/CTK-0(39|4[0-5])--apps-js', p)}):
    base = os.path.basename(d)
    new = os.path.join(os.path.dirname(d), MAP[base[:7]] + base[7:])
    git('mv', d, new)
    print(f'moved {d} -> {new}')
    moved += 1

changed = 0
for f in git('ls-files').splitlines():
    if f.endswith('.listing') or re.match(r'apps/js/corpus/.*\.js$', f) or not os.path.isfile(f):
        continue
    try:
        s = open(f, encoding='utf-8').read()
    except (UnicodeDecodeError, IsADirectoryError):
        continue
    t = ID.sub(lambda m: MAP[m.group(0)], s)
    for a, b in BRANCHES.items():
        t = t.replace(a, b)
    if t != s:
        open(f, 'w', encoding='utf-8').write(t)
        changed += 1
        print(f'edited {f}')
print(f'{moved} directories moved, {changed} files edited')
