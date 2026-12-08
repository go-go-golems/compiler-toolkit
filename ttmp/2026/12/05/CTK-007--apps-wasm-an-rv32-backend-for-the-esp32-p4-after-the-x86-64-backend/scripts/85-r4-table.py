#!/usr/bin/env python3
"""85-r4-table.py — CTK-007 R4's board table: native gcc, WAMR AOT, R3's ours and R4's ours on the PicoCalc's
ESP32-P4, from the results files (no board access). Writes apps/wasm/bench/results/DATE-picocalc-p4-ours-r4.{json,md}.

  python3 -I 85-r4-table.py R4_RUNS.json COMMIT [DATE]
R4_RUNS.json: `p4.ts ours-suite`'s rows for the R4 build (various/r4-board/s2-...-ours-runs.json); native, WAMR AOT and
R3 are the 2026-12-06 files of apps/wasm/bench/results (R3's measurements)."""
import json
import math
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.abspath(os.path.join(here, '../../../../../..'))
res = os.path.join(root, 'apps/wasm/bench/results')
r4_file, commit = sys.argv[1], sys.argv[2]
date = sys.argv[3] if len(sys.argv) > 3 else '2026-12-06'
load = lambda f: json.load(open(os.path.join(res, f)))
nat, wamr, r3 = load('2026-12-06-picocalc-p4.json'), load('2026-12-06-picocalc-p4-wamr-aot.json'), load('2026-12-06-picocalc-p4-ours-runs.json')
r4 = json.load(open(r4_file))
by = lambda d: {r['name']: r for r in d['rows']}
N, W, R3, R4 = by(nat), by(wamr), by(r3), by(r4)
gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
rows, cols = [], {'wamr': [], 'r3': [], 'r4': [], 'r4_wamr': [], 'r4_r3': []}
for name in N:
    n, w, a, b = N[name], W[name], R3[name], R4[name]
    agree = n['checksum'] == w['checksum'] == a['checksum'] == b['checksum'] and all(x['agree'] for x in (n, w, a, b))
    nc = n['median_cycles']
    row = {'name': name, 'n': n['n'], 'checksum': n['checksum'], 'all_agree': agree,
           'native_mcycles': nc / 1e6, 'wamr_aot_mcycles': w['median_cycles'] / 1e6, 'r3_mcycles': a['median_cycles'] / 1e6,
           'r4_mcycles': b['median_cycles'] / 1e6, 'native_ms': n['median_ms'], 'wamr_aot_ms': w['median_ms'],
           'r3_ms': a['median_ms'], 'r4_ms': b['median_ms'],
           'wamr_aot_x': w['median_cycles'] / nc, 'r3_x': a['median_cycles'] / nc, 'r4_x': b['median_cycles'] / nc,
           'r4_over_wamr': b['median_cycles'] / w['median_cycles'], 'r4_over_r3': b['median_cycles'] / a['median_cycles']}
    rows.append(row)
    for k, v in (('wamr', row['wamr_aot_x']), ('r3', row['r3_x']), ('r4', row['r4_x']), ('r4_wamr', row['r4_over_wamr']), ('r4_r3', row['r4_over_r3'])):
        cols[k].append(v)
geo = {k: gm(v) for k, v in cols.items()}
out = {'date': date, 'board': r4.get('board'), 'r4_commit': commit, 'r4_images': r4.get('images'),
       'sources': {'native': '2026-12-06-picocalc-p4.json', 'wamr_aot': '2026-12-06-picocalc-p4-wamr-aot.json',
                   'r3': '2026-12-06-picocalc-p4-ours-runs.json', 'r4': os.path.relpath(r4_file, root)},
       'method': r4.get('method'), 'rows': rows, 'geomean': geo}
base = os.path.join(res, f'{date}-picocalc-p4-ours-r4')
json.dump(out, open(base + '.json', 'w'), indent=1)
L = [f'# Our RV32 backend after CTK-007 R4 on the PicoCalc\'s ESP32-P4, against native gcc, WAMR AOT and R3 ({date})', '',
     'Medians of 5 timed calls of bench_run(n) at the P4 n (Mcycles of mcycle at 360 MHz; in parentheses the ratio to native, '
     'lower is better). WAMR AOT, R3 and R4 run the same `.wasm` modules, all with bounds checks. Native, WAMR AOT and R3 are '
     'R3\'s measurements (`2026-12-06-picocalc-p4{,-wamr-aot,-ours-runs}.json`); R4 is the last board session of the R4 '
     f'diary (compiler at {commit}, `{os.path.relpath(r4_file, root)}`).', '',
     '| benchmark | n | native Mcyc | WAMR AOT Mcyc | R3 ours Mcyc | R4 ours Mcyc | R4 / R3 | R4 / WAMR | checksum | all agree |',
     '|---|--:|--:|--:|--:|--:|--:|--:|---|:-:|']
for r in rows:
    L.append(f"| {r['name']} | {r['n']} | {r['native_mcycles']:.1f} | {r['wamr_aot_mcycles']:.1f} ({r['wamr_aot_x']:.2f}x) | "
             f"{r['r3_mcycles']:.1f} ({r['r3_x']:.2f}x) | {r['r4_mcycles']:.1f} ({r['r4_x']:.2f}x) | {r['r4_over_r3']:.3f} | "
             f"{r['r4_over_wamr']:.2f} | `{r['checksum']}` | {'yes' if r['all_agree'] else 'NO'} |")
L.append(f"| **geomean** (13) | | 1.00 | **{geo['wamr']:.2f}x** | **{geo['r3']:.2f}x** | **{geo['r4']:.2f}x** | **{geo['r4_r3']:.3f}** | **{geo['r4_wamr']:.2f}** | | |")
L += ['', 'R4\'s changes (CTK-007 diary 07): phase 3\'s IR passes in the RV32 pipeline (unrolling, check merging, loop versioning) '
      'with clang\'s negative-index loops versioned; constant offsets and constant addresses folded into immediates; large '
      'constants hoisted out of loops; a local scheduler for load- and mul-use stalls; inlining of small calls and of one '
      'level of direct recursion; shrink-wrapped base cases; stores of 0 from x0.', '']
open(base + '.md', 'w').write('\n'.join(L))
print('\n'.join(L))
