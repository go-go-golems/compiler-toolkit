#!/usr/bin/env python3
# 25-model-table.py — CTK-008 C3: the model table, ctk-c's modules against clang's through our RV32 backend on the P4
# cycle model (CTK-007 scripts/81-model-bench.ts results, --out FILE.json), one column pair per configuration: cycles
# and retired instructions over clang's, with clang's absolute numbers first. Checksums must equal clang's.
#
#   python3 25-model-table.py --clang CLANG.json LABEL=FILE.json ...
import argparse
import json
import math

ap = argparse.ArgumentParser()
ap.add_argument('--clang', required=True)
ap.add_argument('configs', nargs='+')
a = ap.parse_args()

base = {r['name']: r for r in json.load(open(a.clang))['rows']}
cfgs = []
for c in a.configs:
    label, f = c.split('=', 1)
    cfgs.append((label, {r['name']: r for r in json.load(open(f))['rows']}))

head = ['benchmark', 'n', 'clang Mcycles', 'clang Minstret'] + [f'{l} cycles' for l, _ in cfgs] + [f'{l} instret' for l, _ in cfgs]
print('| ' + ' | '.join(head) + ' |')
print('|' + '|'.join(['---'] + ['--:'] * (len(head) - 1)) + '|')
lc = {l: [] for l, _ in cfgs}
li = {l: [] for l, _ in cfgs}
for n, b in base.items():
    cells = [n, str(b['n']), f"{b['cycles'] / 1e6:.2f}", f"{b['instret'] / 1e6:.2f}"]
    for l, rows in cfgs:
        r = rows[n]
        if r['checksum'] != b['checksum'] or r['n'] != b['n']:
            raise SystemExit(f'{l} {n}: checksum {r["checksum"]} (n {r["n"]}) against clang {b["checksum"]} (n {b["n"]})')
        lc[l].append(math.log(r['cycles'] / b['cycles']))
    for l, rows in cfgs:
        cells.append(f"{rows[n]['cycles'] / b['cycles']:.3f}")
    for l, rows in cfgs:
        li[l].append(math.log(rows[n]['instret'] / b['instret']))
        cells.append(f"{rows[n]['instret'] / b['instret']:.3f}")
    print('| ' + ' | '.join(cells) + ' |')
g = lambda xs: math.exp(sum(xs) / len(xs))
print('| **geomean** | | | | ' + ' | '.join(f'**{g(lc[l]):.4f}**' for l, _ in cfgs) + ' | ' + ' | '.join(f'**{g(li[l]):.4f}**' for l, _ in cfgs) + ' |')
