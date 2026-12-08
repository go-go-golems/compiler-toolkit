#!/usr/bin/env python3
"""14-r4-instret-ipc.py — instructions and cycles of our RV32 code against native, R3 and R4, from the board's files.

Written for the phase 5 vault report (CTK-006 diary 07). Reads only JSON results the board sessions wrote; runs no
compiler and touches no device. For each benchmark it prints the median cycles and the instructions retired (median of
the timed runs) of native, R3 and R4, the ratios ours / native for both, and the instructions per cycle (IPC).

Usage (run with python3 -I):
  python3 -I 14-r4-instret-ipc.py R4_WORKTREE [R4_RUNS.json]

R4_WORKTREE is the compiler-toolkit worktree of branch ctk-007/rv32-r4. Native and R3 come from its
apps/wasm/bench/results/2026-12-06-picocalc-p4{,-ours-runs}.json; R4 defaults to board session 3,
ttmp/2026/12/05/CTK-007--*/various/r4-board/s3-366bce6-ours-runs.json.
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
    r4p = sys.argv[2] if len(sys.argv) > 2 else glob.glob(
        os.path.join(wt, 'ttmp/2026/12/05/CTK-007--*/various/r4-board/s3-366bce6-ours-runs.json'))[0]
    by = lambda p: {r['name']: r for r in json.load(open(p))['rows']}
    nat, r3, r4 = by(os.path.join(res, '2026-12-06-picocalc-p4.json')), by(
        os.path.join(res, '2026-12-06-picocalc-p4-ours-runs.json')), by(r4p)
    ins = lambda r: statistics.median(r['instret'])
    print('| benchmark | native Minstr | R3 instr / native | R4 instr / native | R4 cyc / native | IPC native | IPC R3 | IPC R4 |')
    print('|---|--:|--:|--:|--:|--:|--:|--:|')
    g = {'i3': [], 'i4': [], 'c4': []}
    for name, n in nat.items():
        a, b = r3[name], r4[name]
        ni, ai, bi = ins(n), ins(a), ins(b)
        nc, ac, bc = n['median_cycles'], a['median_cycles'], b['median_cycles']
        g['i3'].append(ai / ni); g['i4'].append(bi / ni); g['c4'].append(bc / nc)
        print(f'| {name} | {ni / 1e6:.1f} | {ai / ni:.2f} | {bi / ni:.2f} | {bc / nc:.3f} | {ni / nc:.2f} | {ai / ac:.2f} | {bi / bc:.2f} |')
    gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
    print(f"| **geomean** | | {gm(g['i3']):.3f} | {gm(g['i4']):.3f} | {gm(g['c4']):.3f} | | | |")
    print(f'R4 file: {r4p}')


if __name__ == '__main__':
    main()
