#!/usr/bin/env python3
# 05-table.py — the speed table of three tools/bench runs, base (pre-CTK-032 main), main and the branch: per build, the
# geometric mean of the ratios of medians (branch/base, main/base, branch/main) over the workloads all three have, and
# the workloads whose `ours` ratio moved most, as Markdown.
#   05-table.py BASE.json MAIN.json BRANCH.json [--top N]
import json, math, sys, argparse
ap = argparse.ArgumentParser()
ap.add_argument('base'); ap.add_argument('main'); ap.add_argument('branch')
ap.add_argument('--top', type=int, default=10)
o = ap.parse_args()
def load(f):
    d = json.load(open(f))
    return d, {(c['workload'], c['build']): c for c in d['cells'] if c.get('ok') is not False and c.get('median')}
(db, B), (dm, M), (dx, X) = load(o.base), load(o.main), load(o.branch)
gm = lambda rs: math.exp(sum(map(math.log, rs)) / len(rs)) if rs else float('nan')
print(f"base {db['label']} ({db['commit']}), main {dm['label']} ({dm['commit']}), branch {dx['label']} ({dx['commit']})\n")
print('| build | workloads | branch / base | main / base | branch / main |')
print('|---|---:|---:|---:|---:|')
builds = sorted({k[1] for k in B} & {k[1] for k in M} & {k[1] for k in X}, key=lambda b: ['clang', 'ours', 'ctkc'].index(b) if b in ('clang', 'ours', 'ctkc') else 9)
for b in builds:
    ws = sorted(w for (w, bb) in B if bb == b and (w, b) in M and (w, b) in X)
    r = lambda P, Q: gm([P[(w, b)]['median'] / Q[(w, b)]['median'] for w in ws])
    print(f'| {b}{" (control)" if b == "clang" else ""} | {len(ws)} | {r(X, B):.3f} | {r(M, B):.3f} | {r(X, M):.3f} |')
for b in ('ours', 'ctkc'):
    ws = [w for (w, bb) in B if bb == b and (w, b) in M and (w, b) in X]
    rows = sorted(ws, key=lambda w: -abs(math.log(X[(w, b)]['median'] / B[(w, b)]['median'])) - abs(math.log(M[(w, b)]['median'] / B[(w, b)]['median'])))[:o.top]
    print(f'\n`{b}`, the workloads that moved most (clang on the same workload beside it):\n')
    print('| workload | branch / base | main / base | branch / main | clang branch / base | spread (branch) |')
    print('|---|---:|---:|---:|---:|---:|')
    for w in rows:
        c = (w, 'clang')
        cl = f"{X[c]['median'] / B[c]['median']:.3f}" if c in X and c in B else ''
        print(f"| {w} | {X[(w, b)]['median'] / B[(w, b)]['median']:.3f} | {M[(w, b)]['median'] / B[(w, b)]['median']:.3f} | {X[(w, b)]['median'] / M[(w, b)]['median']:.3f} | {cl} | {X[(w, b)].get('spread', 0):.2f} |")
only = sorted({k for k in X if k not in B})
if only: print('\nOnly in the branch run (no number on base):', ', '.join(f'{w} {b}' for w, b in only))
