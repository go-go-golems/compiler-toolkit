#!/usr/bin/env python3
"""21-r5-instret-ipc.py — instructions and cycles of our RV32 code against native, R4 and R5, from the board's files.

Written for the phase 6 vault report (CTK-006 diary 09); script 14 extended by one column. Reads only JSON results
the board sessions wrote; runs no compiler and touches no device. For each benchmark it prints the instructions
retired (median of the timed runs) of R4 and R5 divided by native's, R5's cycles divided by native's, and the
instructions per cycle (IPC) of native, R4 and R5.

Usage (run with python3 -I):
  python3 -I 21-r5-instret-ipc.py R5_WORKTREE

R5_WORKTREE is the compiler-toolkit worktree of branch ctk-007/rv32-r5. Native comes from its
apps/wasm/bench/results/2026-12-06-picocalc-p4.json; R4 is R4's board session 3
(ttmp/2026/12/05/CTK-007--*/various/r4-board/s3-366bce6-ours-runs.json) and R5 is R5's board session 3
(various/r5-board/s3-59a87c4-ours-runs.json), the runs of the two results tables.
"""
import glob
import json
import math
import os
import statistics
import sys


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    wt = sys.argv[1]
    res = os.path.join(wt, 'apps/wasm/bench/results')
    t = glob.glob(os.path.join(wt, 'ttmp/2026/12/05/CTK-007--*/various'))[0]
    by = lambda p: {r['name']: r for r in json.load(open(p))['rows']}
    nat = by(os.path.join(res, '2026-12-06-picocalc-p4.json'))
    r4 = by(os.path.join(t, 'r4-board/s3-366bce6-ours-runs.json'))
    r5 = by(os.path.join(t, 'r5-board/s3-59a87c4-ours-runs.json'))
    ins = lambda r: statistics.median(r['instret'])
    print('| benchmark | native Minstr | R4 instr / native | R5 instr / native | R5 instr / R4 | R5 cyc / native | IPC native | IPC R4 | IPC R5 |')
    print('|---|--:|--:|--:|--:|--:|--:|--:|--:|')
    g = {'i4': [], 'i5': [], 'c5': [], 'i54': []}
    for name, n in nat.items():
        a, b = r4[name], r5[name]
        ni, ai, bi = ins(n), ins(a), ins(b)
        nc, ac, bc = n['median_cycles'], a['median_cycles'], b['median_cycles']
        g['i4'].append(ai / ni); g['i5'].append(bi / ni); g['c5'].append(bc / nc); g['i54'].append(bi / ai)
        print(f'| {name} | {ni / 1e6:.1f} | {ai / ni:.2f} | {bi / ni:.2f} | {bi / ai:.3f} | {bc / nc:.3f} | {ni / nc:.2f} | {ai / ac:.2f} | {bi / bc:.2f} |')
    gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
    print(f"| **geomean** | | {gm(g['i4']):.3f} | {gm(g['i5']):.3f} | {gm(g['i54']):.3f} | {gm(g['c5']):.3f} | | | |")


if __name__ == '__main__':
    main()
