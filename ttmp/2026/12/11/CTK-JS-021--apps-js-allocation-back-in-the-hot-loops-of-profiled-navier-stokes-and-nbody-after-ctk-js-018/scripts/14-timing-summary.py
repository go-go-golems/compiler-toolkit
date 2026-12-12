#!/usr/bin/env python3
# 14-timing-summary.py BASE.json[,…] AFTER.json[,…] — after ÷ base geometric means per set with and without splay (whose
# node and unprofiled builds slowed as much as its profiled ones), and the binary sizes that changed.
import json, math, sys
PROGRAMS = {'acorn-parse', 'cookie-many', 'crypto', 'deltablue', 'navier-stokes', 'picomatch-many', 'react-ssr', 'richards', 'semver-many', 'splay'}
def load(ps): return {(c['workload'][3:], c['build']): c for p in ps.split(',') for c in json.load(open(p))['cells']}
S, A = load(sys.argv[1]), load(sys.argv[2])
gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
builds = ['node', 'ours', 'ours-pgo', 'ours-wasm', 'ours-pgo-wasm']
sets = {'kernels': lambda w: w not in PROGRAMS and w != 'startup', 'programs': lambda w: w in PROGRAMS, 'programs without splay': lambda w: w in PROGRAMS - {'splay'}}
for name, want in sets.items():
    ws = sorted({w for w, _ in A if want(w)})
    print(f'{name} ({len(ws)}): ' + ', '.join(f'{b} {gm([A[w, b]["median"] / S[w, b]["median"] for w in ws]):.3f}' for b in builds))
size = lambda c: c['detail']['compile']['bytes']
for w in sorted({w for w, _ in A}):
    r = [(b, size(S[w, b]), size(A[w, b])) for b in ('ours-pgo', 'ours-pgo-wasm')]
    if any(x != y for _, x, y in r): print(w, ', '.join(f'{b} {x} -> {y} ({100 * (y / x - 1):+.1f} %)' for b, x, y in r))
