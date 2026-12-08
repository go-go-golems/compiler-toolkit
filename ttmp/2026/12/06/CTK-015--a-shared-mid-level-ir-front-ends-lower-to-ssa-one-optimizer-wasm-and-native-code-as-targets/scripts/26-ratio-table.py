#!/usr/bin/env python3
# 26-ratio-table.py — one Markdown table of several tools/bench results files side by side (CTK-015 phase 4c): for each
# workload, each run's median ratio of a build to the run's baseline (clang), and the geometric mean per column over the
# workloads every column has. Used for AArch64 (bling) beside x86-64 (uu), and before beside after.
#
#   python3 -I 26-ratio-table.py [--workloads kernels|programs|all] TITLE=FILE.json:BUILD[,BUILD…] …
#   e.g. … a64=p4c-a64-k1.json:ours,ctkc x64=p4c-ia-b0.json:ours,ctkc
import json
import math
import sys

args = sys.argv[1:]
which = 'all'
if args and args[0] == '--workloads':
    which, args = args[1], args[2:]
cols = []  # (header, {workload: ratio})
for a in args:
    title, rest = a.split('=', 1)
    path, builds = rest.rsplit(':', 1)
    d = json.load(open(path))
    base = d['config']['baseline']
    med = {}
    for c in d['cells']:
        if c.get('ok') and c.get('median'):
            med[(c['workload'], c['build'])] = c['median']
    for b in builds.split(','):
        r = {}
        for (w, bb), m in med.items():
            if bb == b and (w, base) in med:
                if which == 'kernels' and not w.startswith('kernel/'):
                    continue
                if which == 'programs' and w.startswith('kernel/'):
                    continue
                r[w] = m / med[(w, base)]
        cols.append((f'{title} {b}', r))
ws = sorted({w for _, r in cols for w in r}, key=lambda w: (not w.startswith('kernel/'), w))
order = [w for c in cols for w in c[1]]  # keep the runs' own order where possible
ws = sorted(ws, key=lambda w: order.index(w) if w in order else 1e9)
print('| workload | ' + ' | '.join(h for h, _ in cols) + ' |')
print('|---|' + '---:|' * len(cols))
for w in ws:
    print(f'| {w} | ' + ' | '.join(f'{r[w]:.2f}' if w in r else '' for _, r in cols) + ' |')
common = [w for w in ws if all(w in r for _, r in cols)]
gm = [math.exp(sum(math.log(r[w]) for w in common) / len(common)) if common else float('nan') for _, r in cols]
print(f'| **geometric mean** ({len(common)}) | ' + ' | '.join(f'**{g:.3f}**' for g in gm) + ' |')
