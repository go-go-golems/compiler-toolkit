#!/usr/bin/env python3
"""20-r5-model-steps.py — the P4 cycle model's effect of each R5 step, from CTK-007's saved model runs.

Written for the phase 6 vault report (CTK-006 diary 09). R5 (CTK-007 diary 08) ran the 13 benchmarks on the cycle
model at an eighth of the P4 n after each change and saved the rows in various/r5-model/*.json. This script divides
each run by the previous one: the geometric mean of the cycle ratios and of the instruction ratios over the 13
benchmarks, and every benchmark whose cycles changed by more than 0.5 %. With --sizes it also prints each benchmark's
code bytes per step (the runs' code_bytes). It reads JSON only.

Usage (run with python3 -I):
  python3 -I 20-r5-model-steps.py R5_WORKTREE [--sizes]
"""
import glob
import json
import math
import os
import sys

STEPS = [
    ('00-r4.json', 'R4 images (baseline)'),
    ('01-wrapsplit.json', 'entry values split (c4d940e)'),
    ('02-nat.json', 'native addresses within a block (7e694fe)'),
    ('03-sharecheck.json', 'checks implied by an earlier fast test (d7486a4)'),
    ('04-inline3.json', 'three levels of recursion inlined (ce56f02)'),
    ('05-sink.json', 'pure values sunk into edge blocks (287a89f)'),
    ('06-natbase.json', 'native bases for call-free loops (5a6a168)'),
    ('07-sink-copies.json', 'induction values copied onto exit edges (cbfd166)'),
    ('08-nataddr-blocks.json', 'native addresses across blocks (2667c75)'),
    ('09-nativ.json', 'native induction values (3e6783a)'),
]


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    d = glob.glob(os.path.join(sys.argv[1], 'ttmp/2026/12/05/CTK-007--*/various/r5-model'))[0]
    load = lambda f: {r['name']: r for r in json.load(open(os.path.join(d, f)))['rows']}
    gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
    runs = [load(f) for f, _ in STEPS]
    print('| step | cycles (geomean) | instructions (geomean) | benchmarks changed by more than 0.5 % (cycles) |')
    print('|---|--:|--:|---|')
    for (f, what), a, b in zip(STEPS[1:], runs, runs[1:]):
        c = {k: b[k]['cycles'] / a[k]['cycles'] for k in a}
        i = {k: b[k]['instret'] / a[k]['instret'] for k in a}
        big = ', '.join(f'{k} {v:.3f}' for k, v in sorted(c.items(), key=lambda kv: kv[1]) if abs(v - 1) > 0.005)
        print(f'| {what} | {gm(c.values()):.3f} | {gm(i.values()):.3f} | {big} |')
    c = {k: runs[-1][k]['cycles'] / runs[0][k]['cycles'] for k in runs[0]}
    i = {k: runs[-1][k]['instret'] / runs[0][k]['instret'] for k in runs[0]}
    print(f'| all of R5 against R4 | {gm(c.values()):.3f} | {gm(i.values()):.3f} | |')
    print()
    print('| benchmark | R5/R4 cycles (model) | R5/R4 instructions (model) |')
    print('|---|--:|--:|')
    for k in runs[0]:
        print(f'| {k} | {c[k]:.3f} | {i[k]:.3f} |')
    if '--sizes' in sys.argv:
        print()
        print('| benchmark | ' + ' | '.join(f[:2] for f, _ in STEPS) + ' |')
        print('|---|' + '--:|' * len(STEPS))
        for k in runs[0]:
            print(f'| {k} | ' + ' | '.join(str(r[k].get('code_bytes', '')) for r in runs) + ' |')


if __name__ == '__main__':
    main()
