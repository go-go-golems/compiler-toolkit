#!/usr/bin/env python3
# 31-rv32-gap3-table.py — CTK-014 gap 3: the tables of various/rv32-gap3.md from script 30's JSON (rows per benchmark
# and engine). Prints markdown on stdout:
#   1. cycles and retired instructions of (a) clang -O2 riscv32, (b) clang -O2 wasm32 → our RV32 backend, (c) ctk-c →
#      our RV32 backend, the ratios b/a and c/a, and their geomeans; checksums must agree (exit 1 otherwise)
#   2. the stack-placement check: a with its stack in PSRAM (engine a-psram) over a, where it was run
#   3. the variants of (a) that were run (a-unroll, a-tune, a-nobuiltin, a-best): cycles, and b over each and over the best
#   4. for every benchmark where b/REF > --threshold (default 1.10; REF = --ref, default a): the cycles of REF and b by
#      event group (instructions, load-use and other interlocks, branches, calls/returns, data and fetch memory, f64
#      helper hooks), the difference b - REF per group, and the instruction mix (loads, stores, branches, jumps, calls)
#      of both. --ref best: per benchmark, the fastest native engine
#
#   python3 31-rv32-gap3-table.py various/rv32-gap3.json [--threshold 1.10] [--ref a|a-tune|…|best] [--only-breakdown]
import argparse
import json
import math

ap = argparse.ArgumentParser()
ap.add_argument('file')
ap.add_argument('--threshold', type=float, default=1.10)
ap.add_argument('--ref', default='a')
ap.add_argument('--only-breakdown', action='store_true')
a = ap.parse_args()
d = json.load(open(a.file))
rows = d['rows']
names = list(dict.fromkeys(r['name'] for r in rows))
by = {(r['name'], r['engine']): r for r in rows}
M = lambda x: f'{x / 1e6:.2f}'
geo = lambda xs: math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else float("nan")

bad = False
out = print
if a.only_breakdown:
    print = lambda *x, **k: None
print('| benchmark | n | (a) clang rv32 Mcycles | (b) clang→wasm→ours Mcycles | (c) ctk-c→wasm→ours Mcycles | **b/a** | **c/a** | (a) Minstret | (b) Minstret | (c) Minstret | instret b/a | instret c/a | checksum |')
print('|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|')
rb, rc, ib, ic = [], [], [], []
for n in names:
    ra, b, c = by.get((n, 'a')), by.get((n, 'b')), by.get((n, 'c'))
    if not (ra and b and c):
        continue
    sums = {ra['checksum'], b['checksum'], c['checksum']}
    if len(sums) != 1:
        bad = True
    rb.append(b['cycles'] / ra['cycles'])
    rc.append(c['cycles'] / ra['cycles'])
    ib.append(b['instret'] / ra['instret'])
    ic.append(c['instret'] / ra['instret'])
    print(f"| {n} | {ra['n']} | {M(ra['cycles'])} | {M(b['cycles'])} | {M(c['cycles'])} | **{rb[-1]:.3f}** | **{rc[-1]:.3f}** | "
          f"{M(ra['instret'])} | {M(b['instret'])} | {M(c['instret'])} | {ib[-1]:.3f} | {ic[-1]:.3f} | "
          f"{'`' + ra['checksum'] + '`' if len(sums) == 1 else '**differ** ' + ' '.join(sorted(sums))} |")
print(f'| **geomean** | | | | | **{geo(rb):.3f}** | **{geo(rc):.3f}** | | | | {geo(ib):.3f} | {geo(ic):.3f} | |')

f64 = [n for n in names if (n, 'a') in by and by[(n, 'a')]['ev'].get('stub', 0)]
if f64:
    print('\nThe f64 kernels: calls of the stubbed f64 helpers (same count = same f64 work), the share of (a)\'s cycles')
    print('spent in the helper hooks (the same for every engine), and the ratios of the cycles outside the hooks.\n')
    print('| benchmark | helper calls a / b / c | hook share of (a) | b/a outside the hooks | c/a outside the hooks |')
    print('|---|--:|--:|--:|--:|')
    for n in f64:
        x, y, z = by[(n, 'a')], by[(n, 'b')], by[(n, 'c')]
        o = lambda r: r['cycles'] - r['cyc'].get('stub', 0)
        print(f"| {n} | {x['ev']['stub']:.0f} / {y['ev'].get('stub', 0):.0f} / {z['ev'].get('stub', 0):.0f} | "
              f"{x['cyc']['stub'] / x['cycles']:.3f} | {o(y) / o(x):.3f} | {o(z) / o(x):.3f} |")

ps = [(n, by[(n, 'a')], by[(n, 'a-psram')]) for n in names if (n, 'a-psram') in by and (n, 'a') in by]
if ps:
    print('\nStack placement check: (a) with its stack in PSRAM above .bss (where clang\'s wasm keeps its shadow stack)')
    print('over (a) with the stack in SRAM (the native stack of our images).\n')
    print('| benchmark | a Mcycles | a-psram Mcycles | a-psram / a | checksum equal |')
    print('|---|--:|--:|--:|:-:|')
    for n, x, y in ps:
        print(f"| {n} | {M(x['cycles'])} | {M(y['cycles'])} | {y['cycles'] / x['cycles']:.4f} | {'yes' if x['checksum'] == y['checksum'] else '**no**'} |")

VARS = [e for e in ['a-unroll', 'a-tune', 'a-nobuiltin', 'a-best'] if any((n, e) in by for n in names)]
NATIVE = ['a'] + VARS
best = {n: min((by[(n, e)] for e in NATIVE if (n, e) in by), key=lambda r: r['cycles']) for n in names if (n, 'a') in by}
if VARS:
    print('\nVariants of (a): the same sources and placement, other clang flags (see the method). Cycles in millions;')
    print('b over each; the last columns: the fastest native engine and b over it.\n')
    head = ['benchmark', 'a'] + VARS + ['b'] + ['b/a'] + [f'b/{v}' for v in VARS] + ['fastest native', 'b/fastest', 'c/fastest']
    print('| ' + ' | '.join(head) + ' |')
    print('|---|' + '|'.join(['--:'] * (len(head) - 4)) + '|---|--:|--:|')
    gv = {v: [] for v in ['a'] + VARS + ['best', 'cbest']}
    for n in names:
        if (n, 'b') not in by or (n, 'a') not in by:
            continue
        b = by[(n, 'b')]
        cells = [n] + [M(by[(n, e)]['cycles']) if (n, e) in by else '' for e in NATIVE] + [M(b['cycles'])]
        for e in NATIVE:
            r = b['cycles'] / by[(n, e)]['cycles']
            gv[e].append(r)
            cells.append(f'{r:.3f}')
        bb = best[n]
        gv['best'].append(b['cycles'] / bb['cycles'])
        gv['cbest'].append(by[(n, 'c')]['cycles'] / bb['cycles'])
        cells += [bb['engine'], f"**{b['cycles'] / bb['cycles']:.3f}**", f"{by[(n, 'c')]['cycles'] / bb['cycles']:.3f}"]
        if any(by[(n, e)]['checksum'] != b['checksum'] for e in NATIVE if (n, e) in by):
            bad = True
        print('| ' + ' | '.join(cells) + ' |')
    print('| **geomean** | ' + ' | '.join([''] * (len(NATIVE) + 1)) + ' | ' + ' | '.join(f'**{geo(gv[e]):.3f}**' for e in NATIVE) + f" | | **{geo(gv['best']):.3f}** | {geo(gv['cbest']):.3f} |")
print = out

GROUPS = [
    ('instructions (retire)', ['retire']),
    ('load-use interlock (hz.load)', ['hz.load']),
    ('mul/div interlock (hz.mul, hz.div)', ['hz.mul', 'hz.div']),
    ('other interlock (hz.other: store data, store-load)', ['hz.other']),
    ('taken branches/jumps, BTB hit (br.hit0/1/2)', ['br.hit0', 'br.hit1', 'br.hit2']),
    ('taken, not in BTB (br.nobtb)', ['br.nobtb']),
    ('mispredicted (br.mis)', ['br.mis']),
    ('returns, indirect jumps (ret.*, jalr)', ['ret.hit', 'ret.miss', 'jalr']),
    ('data memory (d.*, s.*, wb)', ['d.l2', 'd.psram', 'd.flash', 'd.sram', 's.l2', 's.psram', 's.flash', 's.sram', 'wb', 'd.xl2', 'd.xpsram']),
    ('instruction fetch (i.*)', ['i.l2', 'i.psram', 'i.flash', 'i.sram', 'fetch.straddle']),
    ('f64 helper hooks (stub)', ['stub']),
]
ref = (lambda n: best[n]) if a.ref == 'best' else (lambda n: by.get((n, a.ref)))
losers = [n for n in names if ref(n) and (n, 'b') in by and by[(n, 'b')]['cycles'] / ref(n)['cycles'] > a.threshold]
for n in losers:
    x, y = ref(n), by[(n, 'b')]
    R = x['engine']
    print(f"\n#### {n}: b/{R} = {y['cycles'] / x['cycles']:.3f} (n = {x['n']})\n")
    print(f'| cycles by event group | ({R}) Mcycles | (b) Mcycles | b − {R} Mcycles | share of the gap |')
    print('|---|--:|--:|--:|--:|')
    gap = y['cycles'] - x['cycles']
    for label, ks in GROUPS:
        ca = sum(x['cyc'].get(k, 0) for k in ks)
        cb = sum(y['cyc'].get(k, 0) for k in ks)
        if not ca and not cb:
            continue
        print(f'| {label} | {M(ca)} | {M(cb)} | {M(cb - ca)} | {100 * (cb - ca) / gap:.0f} % |')
    print(f"| **total** | {M(x['cycles'])} | {M(y['cycles'])} | {M(gap)} | 100 % |")
    print()
    print(f'| events (millions) | ({R}) | (b) | b/{R} |')
    print('|---|--:|--:|--:|')
    rowsx = [('retired instructions', x['instret'], y['instret'])]
    for k in ['loads', 'stores', 'branches', 'taken', 'jumps', 'calls', 'muldiv', 'hooks']:
        rowsx.append((k, x['mix'].get(k, 0), y['mix'].get(k, 0)))
    for k in ['hz.load', 'hz.mul', 'hz.other', 'br.mis', 'br.nobtb', 'ret.miss', 'jalr', 'd.l2', 'd.psram', 's.l2', 's.psram', 'i.l2', 'i.psram']:
        if x['ev'].get(k, 0) or y['ev'].get(k, 0):
            rowsx.append((f'{k} events', x['ev'].get(k, 0), y['ev'].get(k, 0)))
    for label, va, vb in rowsx:
        print(f"| {label} | {va / 1e6:.3f} | {vb / 1e6:.3f} | {(vb / va if va else float('inf')):.3f} |")

if bad:
    raise SystemExit('checksums differ')
