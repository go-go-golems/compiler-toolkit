#!/usr/bin/env python3
# 24-board-table.py — CTK-008 C3: the board table, ctk-c's modules next to clang's (both through our RV32 backend) and
# native gcc, from the results of scripts/22-board-bench.ts and the committed native run of R3
# (apps/wasm/bench/results/2026-12-06-picocalc-p4.json). Medians of mcycle (Mcycles at 360 MHz); in parentheses the
# ratio to native; the last columns are ctk-c's sets over clang's.
#
#   python3 24-board-table.py --native NATIVE.json --ref clang RESULTS.json... [--sets clang,ctkc0,ctkc1]
#     [--label set=text ...]
import argparse
import json
import math

ap = argparse.ArgumentParser()
ap.add_argument('--native', required=True)
ap.add_argument('--ref', default='clang')
ap.add_argument('--sets', default='')
ap.add_argument('--label', action='append', default=[])
ap.add_argument('files', nargs='+')
a = ap.parse_args()

native = {r['name']: r for r in json.load(open(a.native))['rows']}
rows = {}
order = []
for f in a.files:
    for r in json.load(open(f))['rows']:
        if 'error' in r:
            raise SystemExit(f"{f}: {r['name']} {r['set']}: {r['error']}")
        rows[(r['name'], r['set'])] = r
        if r['set'] not in order:
            order.append(r['set'])
sets = a.sets.split(',') if a.sets else order
labels = dict(x.split('=', 1) for x in a.label)
names = [n for n in native if any((n, s) in rows for s in sets)]
others = [s for s in sets if s != a.ref]

head = ['benchmark', 'n', 'native Mcyc'] + [f"{labels.get(s, s)} Mcyc" for s in sets] + [f"{labels.get(s, s)} / {labels.get(a.ref, a.ref)}" for s in others] + ['checksums = host']
print('| ' + ' | '.join(head) + ' |')
print('|' + '|'.join(['---', '--:'] + ['--:'] * (1 + len(sets) + len(others)) + [':-:']) + '|')
logs = {s: [] for s in sets}
rel = {s: [] for s in others}
for n in names:
    nat = native[n]['median_cycles']
    cells = [n, str(native[n]['n']), f"{nat / 1e6:.1f}"]
    ok = native[n]['agree']
    for s in sets:
        r = rows[(n, s)]
        ok = ok and r['agree']
        cells.append(f"{r['median_cycles'] / 1e6:.1f} ({r['median_cycles'] / nat:.2f}x)")
        logs[s].append(math.log(r['median_cycles'] / nat))
    for s in others:
        q = rows[(n, s)]['median_cycles'] / rows[(n, a.ref)]['median_cycles']
        rel[s].append(math.log(q))
        cells.append(f"{q:.3f}")
    cells.append('yes' if ok else 'NO')
    print('| ' + ' | '.join(cells) + ' |')
g = lambda xs: math.exp(sum(xs) / len(xs))
print('| **geomean** (%d) | | 1.00 | ' % len(names) + ' | '.join(f"**{g(logs[s]):.3f}x**" for s in sets) + ' | ' + ' | '.join(f"**{g(rel[s]):.3f}**" for s in others) + ' | |')
