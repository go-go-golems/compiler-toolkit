#!/usr/bin/env python3
# 04-compare.py — CTK-JS-021 timing: three runs per workload and build, median ms: c028429 (CTK-JS-018's js018i-before),
# 08bafb2 (CTK-JS-018's js018i-after: the same compiler as this branch's base) and this branch (js021-after).
#   python3 -I 04-compare.py BEFORE.json[,…] BASE.json[,…] AFTER.json[,…] [BUILDS]
# Prints a Markdown table per set (kernels, programs): each build's base → after ms and ratio, the ratio to c028429,
# the Wasm builds' collections (detail.gc), then the geometric means of after ÷ base and after ÷ c028429 per build.
import json, math, sys

before, base, after = (sys.argv[i] for i in (1, 2, 3))
builds = (sys.argv[4] if len(sys.argv) > 4 else 'ours,ours-pgo,ours-wasm,ours-pgo-wasm,node').split(',')
PROGRAMS = {'acorn-parse', 'cookie-many', 'crypto', 'deltablue', 'navier-stokes', 'picomatch-many', 'react-ssr', 'richards', 'semver-many', 'splay'}


def load(paths):
    cells = {}
    for p in paths.split(','):
        for c in json.load(open(p))['cells']:
            cells[(c['workload'].removeprefix('js/'), c['build'])] = c
    return cells


B, S, A = load(before), load(base), load(after)
gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs)) if xs else float('nan')
def gc(c):
    g = (c.get('detail') or {}).get('gc')
    return max(g) if isinstance(g, list) and g else g
for title, inset in (('kernels', lambda w: w not in PROGRAMS), ('programs', lambda w: w in PROGRAMS)):
    ws = sorted({w for (w, _) in A if inset(w) and w != 'startup'})
    print(f'\n### {title}\n')
    print('| workload | ' + ' | '.join(f'{b}: base → after (÷base; ÷c028429)' for b in builds) + ' | gc pgo-wasm c028429 / base / after |')
    print('|---|' + '---:|' * (len(builds) + 1))
    ra = {b: [] for b in builds}
    rb = {b: [] for b in builds}
    for w in ws:
        row = []
        for b in builds:
            a, s, o = A.get((w, b)), S.get((w, b)), B.get((w, b))
            if not (a and s):
                row.append('–')
                continue
            x, y = a['median'] / 1e6, s['median'] / 1e6
            ra[b].append(x / y)
            r = f'{y:.0f} → {x:.0f} ({x / y:.2f}'
            if o:
                rb[b].append(x / (o['median'] / 1e6))
                r += f'; {x / (o["median"] / 1e6):.2f}'
            row.append(r + ')')
        g = [gc(c) if c else None for c in (B.get((w, 'ours-pgo-wasm')), S.get((w, 'ours-pgo-wasm')), A.get((w, 'ours-pgo-wasm')))]
        print(f'| {w} | ' + ' | '.join(row) + f' | {" / ".join("–" if x is None else str(x) for x in g)} |')
    print('| **geomean ÷ base** | ' + ' | '.join(f'**{gm(ra[b]):.3f}**' for b in builds) + ' | |')
    print('| **geomean ÷ c028429** | ' + ' | '.join(f'**{gm(rb[b]):.3f}**' for b in builds) + ' | |')
