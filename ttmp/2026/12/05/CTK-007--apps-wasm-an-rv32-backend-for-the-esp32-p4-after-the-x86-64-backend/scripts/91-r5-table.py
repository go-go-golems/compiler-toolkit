#!/usr/bin/env python3
"""91-r5-table.py — CTK-007 R5's board table: native gcc, WAMR AOT, R3's, R4's and R5's ours on the PicoCalc's ESP32-P4,
from the results files (no board access). Writes apps/wasm/bench/results/DATE-picocalc-p4-ours-r5.{json,md}, or with
-2, -3, ... appended when one of the two exists already (nothing is overwritten).

  python3 -I 91-r5-table.py R5_RUNS.json COMMIT [DATE]
R5_RUNS.json: `p4.ts ours-suite`'s rows for the R5 build (various/r5-board/s...-ours-runs.json); native, WAMR AOT and
R3 are the 2026-12-06 files of apps/wasm/bench/results (R3's measurements), R4 the runs R4's table used
(various/r4-board/s3-366bce6-ours-runs.json)."""
import json
import math
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
tdir = os.path.dirname(here)
root = os.path.abspath(os.path.join(here, '../../../../../..'))
res = os.path.join(root, 'apps/wasm/bench/results')
r5_file, commit = sys.argv[1], sys.argv[2]
date = sys.argv[3] if len(sys.argv) > 3 else '2026-12-06'
load = lambda f: json.load(open(os.path.join(res, f)))
r4_file = os.path.join(tdir, 'various/r4-board/s3-366bce6-ours-runs.json')
nat, wamr, r3 = load('2026-12-06-picocalc-p4.json'), load('2026-12-06-picocalc-p4-wamr-aot.json'), load('2026-12-06-picocalc-p4-ours-runs.json')
r4, r5 = json.load(open(r4_file)), json.load(open(r5_file))
by = lambda d: {r['name']: r for r in d['rows']}
N, W, R3, R4, R5 = by(nat), by(wamr), by(r3), by(r4), by(r5)
gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
keys = ('wamr', 'r3', 'r4', 'r5', 'r5_wamr', 'r5_r4')
rows, cols = [], {k: [] for k in keys}
for name in N:
    n, w, a, b, c = N[name], W[name], R3[name], R4[name], R5[name]
    runs = (n, w, a, b, c)
    agree = len({x['checksum'] for x in runs}) == 1 and all(x['agree'] for x in runs)
    nc = n['median_cycles']
    row = {'name': name, 'n': n['n'], 'checksum': n['checksum'], 'all_agree': agree,
           'native_mcycles': nc / 1e6, 'wamr_aot_mcycles': w['median_cycles'] / 1e6, 'r3_mcycles': a['median_cycles'] / 1e6,
           'r4_mcycles': b['median_cycles'] / 1e6, 'r5_mcycles': c['median_cycles'] / 1e6,
           'native_ms': n['median_ms'], 'wamr_aot_ms': w['median_ms'], 'r3_ms': a['median_ms'], 'r4_ms': b['median_ms'],
           'r5_ms': c['median_ms'],
           'wamr_aot_x': w['median_cycles'] / nc, 'r3_x': a['median_cycles'] / nc, 'r4_x': b['median_cycles'] / nc,
           'r5_x': c['median_cycles'] / nc,
           'r5_over_wamr': c['median_cycles'] / w['median_cycles'], 'r5_over_r4': c['median_cycles'] / b['median_cycles']}
    rows.append(row)
    for k, v in zip(keys, (row['wamr_aot_x'], row['r3_x'], row['r4_x'], row['r5_x'], row['r5_over_wamr'], row['r5_over_r4'])):
        cols[k].append(v)
geo = {k: gm(v) for k, v in cols.items()}
rel = lambda f: os.path.relpath(f, root)
out = {'date': date, 'board': r5.get('board'), 'r5_commit': commit, 'r5_images': r5.get('images'),
       'sources': {'native': '2026-12-06-picocalc-p4.json', 'wamr_aot': '2026-12-06-picocalc-p4-wamr-aot.json',
                   'r3': '2026-12-06-picocalc-p4-ours-runs.json', 'r4': rel(r4_file), 'r5': rel(r5_file)},
       'method': r5.get('method'), 'rows': rows, 'geomean': geo}


def fresh(base):
    taken = lambda b: os.path.exists(b + '.json') or os.path.exists(b + '.md')
    if not taken(base):
        return base
    k = 2
    while taken(f'{base}-{k}'):
        k += 1
    return f'{base}-{k}'


base = fresh(os.path.join(res, f'{date}-picocalc-p4-ours-r5'))
L = [f'# Our RV32 backend after CTK-007 R5 on the PicoCalc\'s ESP32-P4, against native gcc, WAMR AOT, R3 and R4 ({date})', '',
     'Medians of 5 timed calls of bench_run(n) at the P4 n (Mcycles of mcycle at 360 MHz; in parentheses the ratio to native, '
     'lower is better). WAMR AOT, R3, R4 and R5 run the same `.wasm` modules, all with bounds checks. Native, WAMR AOT and R3 '
     'are R3\'s measurements (`2026-12-06-picocalc-p4{,-wamr-aot,-ours-runs}.json`), R4 the runs of R4\'s table '
     f'(`{rel(r4_file)}`); R5 is the last board session of the R5 diary (compiler at {commit}, `{rel(r5_file)}`).', '',
     '| benchmark | n | native Mcyc | WAMR AOT Mcyc | R3 ours Mcyc | R4 ours Mcyc | R5 ours Mcyc | R5 / R4 | R5 / WAMR | checksum | all agree |',
     '|---|--:|--:|--:|--:|--:|--:|--:|--:|---|:-:|']
for r in rows:
    L.append(f"| {r['name']} | {r['n']} | {r['native_mcycles']:.1f} | {r['wamr_aot_mcycles']:.1f} ({r['wamr_aot_x']:.2f}x) | "
             f"{r['r3_mcycles']:.1f} ({r['r3_x']:.2f}x) | {r['r4_mcycles']:.1f} ({r['r4_x']:.2f}x) | "
             f"{r['r5_mcycles']:.1f} ({r['r5_x']:.2f}x) | {r['r5_over_r4']:.3f} | {r['r5_over_wamr']:.2f} | `{r['checksum']}` | "
             f"{'yes' if r['all_agree'] else 'NO'} |")
L.append(f"| **geomean** (13) | | 1.00 | **{geo['wamr']:.2f}x** | **{geo['r3']:.2f}x** | **{geo['r4']:.2f}x** | **{geo['r5']:.3f}x** | "
         f"**{geo['r5_r4']:.3f}** | **{geo['r5_wamr']:.2f}** | | |")
L += ['', 'R5\'s changes (CTK-007 diary 08): entry values split at the entry\'s branch so that base cases run without a frame '
      '(wrapsplit.ts); accesses of one block through one address register share s11 + x (nataddr.ts); a check that an earlier '
      'fast test of the same register implies is left out, its slow path continuing in a cold copy (emit.ts); three levels of '
      'direct recursion inlined (inline.ts); pure values sunk into the edge block that uses them, so that loop increments '
      'coalesce (sink.ts); a call-free loop\'s accesses at invariant base + index through s11 + base made before the loop '
      '(natbase.ts).', '']
json.dump(out, open(base + '.json', 'w'), indent=1)
open(base + '.md', 'w').write('\n'.join(L))
print(base)
print('\n'.join(L))
