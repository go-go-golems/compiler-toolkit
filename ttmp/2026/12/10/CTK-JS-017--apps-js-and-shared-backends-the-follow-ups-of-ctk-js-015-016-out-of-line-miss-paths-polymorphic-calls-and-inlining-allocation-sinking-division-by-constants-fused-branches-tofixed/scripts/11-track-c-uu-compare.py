#!/usr/bin/env python3
# 11-track-c-uu-compare.py — CTK-JS-017 Track C: a timing run against the baseline, per workload and build.
#
#   python3 -I scripts/11-track-c-uu-compare.py sources/track-c/timing/uu uu before-k final3-k
#
# Reads sources/track-c/timing/<host>/ctk-js-017c-<host>-<label>.json (tools/bench-js's JSON: cells with the median
# wall time of a process in ns, startup included; `noisy` when the rounds spread over 10 % of the median). Prints a
# Markdown table: ours, ours-pgo, ours-pgo-wasm, before → after in ms with after ÷ before (`~` a noisy cell), the
# same ÷ node's after, and the geometric mean of after ÷ before per build. (From the build agent's scratchpad cmp.py.)
import json, math, sys

d, host, before, after = sys.argv[1:5]
BUILDS = ['ours', 'ours-pgo', 'ours-pgo-wasm']

def load(label):
    cells = json.load(open(f'{d}/ctk-js-017c-{host}-{label}.json'))['cells']
    return {(c['workload'], c['build']): c for c in cells}

b, a = load(before), load(after)
ratios = {x: [] for x in BUILDS}
print('| kernel | ' + ' | '.join(f'{x} ms before → after (×)' for x in BUILDS) + ' | ' + ' | '.join(f'{x} ÷ node' for x in BUILDS) + ' |')
print('|---|' + '---:|' * (2 * len(BUILDS)))
for w in sorted({k[0] for k in a}):
    if w == 'js/startup':
        continue
    row, rel = [], []
    node_b, node_a = b.get((w, 'node')), a.get((w, 'node'))
    for x in BUILDS:
        cb, ca = b.get((w, x)), a.get((w, x))
        if not (cb and ca and cb['ok'] and ca['ok']):
            row.append('–'); rel.append('–'); continue
        mb, ma = cb['median'] / 1e6, ca['median'] / 1e6
        nb = '~' if cb['noisy'] else ''
        na = '~' if ca['noisy'] else ''
        row.append(f'{mb:.0f}{nb} → {ma:.0f}{na} ({ma / mb:.2f})')
        ratios[x].append(ma / mb)
        if node_b and node_a:
            rel.append(f"{mb / (node_b['median'] / 1e6):.2f} → {ma / (node_a['median'] / 1e6):.2f}")
        else:
            rel.append('–')
    print(f"| {w.removeprefix('js/')} | " + ' | '.join(row) + ' | ' + ' | '.join(rel) + ' |')
gm = lambda r: math.exp(sum(map(math.log, r)) / len(r))
print('| geometric mean, after ÷ before | ' + ' | '.join(f'{gm(ratios[x]):.3f} ({len(ratios[x])})' if ratios[x] else '–' for x in BUILDS) + ' | | | |')
