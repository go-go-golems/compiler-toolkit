#!/usr/bin/env python3
"""84-board-vs-model.py — CTK-007 R4: a board session's `p4.ts ours-suite` rows against R3's board rows, native's, and
the cycle model's prediction (the model's ratio of a run to R3's model run, applied to R3's board cycles).

  python3 -I 84-board-vs-model.py BOARD_RUNS.json MODEL.json [R3_RUNS.json R3_MODEL.json NATIVE.json]

Defaults: R3's runs and native from apps/wasm/bench/results/2026-12-06-picocalc-p4{-ours-runs,}.json, R3's model run
various/r4-model/00-r3.json. Prints a markdown table and the geomeans."""
import json
import math
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
tdir = os.path.dirname(here)
root = os.path.abspath(os.path.join(tdir, '../../../../..'))
res = os.path.join(root, 'apps/wasm/bench/results')
a = sys.argv[1:]
board = json.load(open(a[0]))
model = json.load(open(a[1]))
r3 = json.load(open(a[2] if len(a) > 2 else os.path.join(res, '2026-12-06-picocalc-p4-ours-runs.json')))
r3m = json.load(open(a[3] if len(a) > 3 else os.path.join(tdir, 'various/r4-model/00-r3.json')))
nat = json.load(open(a[4] if len(a) > 4 else os.path.join(res, '2026-12-06-picocalc-p4.json')))
by = lambda rows: {r['name']: r for r in rows}
B, M, R, RM, N = by(board['rows']), by(model['rows']), by(r3['rows']), by(r3m['rows']), by(nat['rows'])
g = {k: [] for k in ('b_r3', 'm_r3', 'b_nat', 'r3_nat', 'pred')}
print('| benchmark | R3 Mcyc | now Mcyc | now / R3 (board) | now / R3 (model) | model error | R3 / native | now / native | checksum |')
print('|---|--:|--:|--:|--:|--:|--:|--:|:-:|')
for name, b in B.items():
    r, m, rm, n = R[name], M[name], RM[name], N[name]
    bc, rc = b['median_cycles'], r['median_cycles']
    nc = n.get('median_cycles') or n['median_ms'] * 360e3
    br, mr = bc / rc, m['cycles'] / rm['cycles']
    g['b_r3'].append(br); g['m_r3'].append(mr); g['b_nat'].append(bc / nc); g['r3_nat'].append(rc / nc)
    ok = 'ok' if b['agree'] and b['checksum'] == r['checksum'] else 'DIFF'
    print(f"| {name} | {rc / 1e6:.1f} | {bc / 1e6:.1f} | {br:.3f} | {mr:.3f} | {mr / br - 1:+.1%} | {rc / nc:.2f} | {bc / nc:.2f} | {ok} |")
gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
print(f"| **geomean** | | | **{gm(g['b_r3']):.3f}** | {gm(g['m_r3']):.3f} | | {gm(g['r3_nat']):.3f} | **{gm(g['b_nat']):.3f}** | |")
