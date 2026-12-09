#!/usr/bin/env python3
# 01-compare.py — compare two tools/bench result files (ctk-bench/1): per build, the ratio of medians B/A per workload
# and the geometric mean over the workloads both have. Usage: 01-compare.py A.json B.json [--builds ours,clang] [--min 1.03]
import json, math, sys, argparse
ap = argparse.ArgumentParser()
ap.add_argument('a'); ap.add_argument('b')
ap.add_argument('--builds', default=None)
ap.add_argument('--show', type=float, default=0.0, help='list workloads whose |ratio-1| exceeds this')
ap.add_argument('--norm', default=None, help='divide each ratio by this build\'s ratio on the same workload (a control)')
o = ap.parse_args()
def cells(f):
    d = json.load(open(f))
    out = {}
    for c in d['cells']:
        if c.get('ok') is False or c.get('median') is None: continue
        out[(c['workload'], c['build'], c['engine'])] = c
    return d, out
da, A = cells(o.a); db, B = cells(o.b)
print(f"A: {da.get('label')} {da.get('commit')}  B: {db.get('label')} {db.get('commit')}")
builds = o.builds.split(',') if o.builds else sorted({k[1] for k in A} & {k[1] for k in B})
for build in builds:
    keys = sorted(k for k in A if k[1] == build and k in B)
    rs = []
    rows = []
    for k in keys:
        r = B[k]['median'] / A[k]['median']
        if o.norm:
            kc = (k[0], o.norm, k[2])
            if kc in A and kc in B: r /= B[kc]['median'] / A[kc]['median']
            else: continue
        rs.append(r); rows.append((r, k[0], A[k]['median'], B[k]['median'], A[k].get('spread'), B[k].get('spread')))
    if not rs: continue
    g = math.exp(sum(math.log(r) for r in rs) / len(rs))
    print(f"{build}: geomean {g:.3f} over {len(rs)} workloads" + (f" (normalized by {o.norm})" if o.norm else ''))
    for r, w, ma, mb, sa, sb in sorted(rows, reverse=True):
        if abs(r - 1) >= o.show: print(f"   {r:6.3f}  {w:45s} {ma:10.1f} {mb:10.1f}   spread {sa:.2f} {sb:.2f}")
