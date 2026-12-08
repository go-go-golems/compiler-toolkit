#!/usr/bin/env python3
"""16-r4-model-steps.py — the P4 cycle model's effect of each R4 step, from CTK-007's saved model runs.

Written for the phase 5 vault report (CTK-006 diary 07). R4 (CTK-007 diary 07) ran the 13 benchmarks on the cycle
model at an eighth of the P4 n after each change and saved the rows in various/r4-model/*.json. This script divides
each run by the previous one: the geometric mean of the cycle ratios and of the instruction ratios over the 13
benchmarks, and every benchmark whose cycles changed by more than 0.5 %. It reads JSON only.

Usage (run with python3 -I):
  python3 -I 16-r4-model-steps.py R4_WORKTREE
"""
import glob
import json
import math
import os
import sys

STEPS = [
    ('00-r3.json', 'R3 images (baseline)'),
    ('01-merge.json', 'merge of phase 3 (1b42854)'),
    ('05-wrap2.json', "phase 3's passes, folding, sums that all wrap (17c7381, 5549b85)"),
    ('06-hoist.json', 'constants out of call-free loops (437cb38)'),
    ('07-loadk.json', 'constant addresses as off(s11) (9127789)'),
    ('08-sched.json', 'list scheduler (968d28e)'),
    ('09-inline.json', 'inlining (d6e5397)'),
    ('10-wrap.json', 'shrink-wrapping (9223b7d)'),
    ('11-x0.json', 'stores of 0 from x0 (366bce6)'),
]


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    d = glob.glob(os.path.join(sys.argv[1], 'ttmp/2026/12/05/CTK-007--*/various/r4-model'))[0]
    load = lambda f: {r['name']: r for r in json.load(open(os.path.join(d, f)))['rows']}
    gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
    print('| step | cycles (geomean) | instructions (geomean) | benchmarks changed by more than 0.5 % (cycles) |')
    print('|---|--:|--:|---|')
    runs = [load(f) for f, _ in STEPS]
    for (f, what), a, b in zip(STEPS[1:], runs, runs[1:]):
        c = {k: b[k]['cycles'] / a[k]['cycles'] for k in a}
        i = {k: b[k]['instret'] / a[k]['instret'] for k in a}
        big = ', '.join(f'{k} {v:.3f}' for k, v in c.items() if abs(v - 1) > 0.005)
        print(f'| {what} | {gm(c.values()):.3f} | {gm(i.values()):.3f} | {big} |')
    c = {k: runs[-1][k]['cycles'] / runs[0][k]['cycles'] for k in runs[0]}
    print(f'| all of R4 against R3 | {gm(c.values()):.3f} | | |')


if __name__ == '__main__':
    main()
