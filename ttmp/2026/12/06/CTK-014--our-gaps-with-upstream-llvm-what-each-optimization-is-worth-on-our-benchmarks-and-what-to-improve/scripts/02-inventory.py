#!/usr/bin/env python3
# 02-inventory.py — the inventory of CTK-014: every benchmark and real-world workload with its latest ratios, per
# compiler pair and machine, from the measurements that exist (no new runs). The three gaps, measured apart:
#   gap 1  ctk-c's Wasm over clang -O2's Wasm, both on our backend         (C front and middle end)
#   gap 2  clang's Wasm on our backend over clang -O2 native               (the Wasm backend and Wasm itself)
#   gap 3  our RV32 code over clang -O2 rv32imafc, on the P4 cycle model   (the RV32 backend)
# Inputs (one directory, copied from where the runs left them; a missing file leaves its columns empty):
#   ctk013-uu-{1,2,3}.json       kernels on uu, x86-64 (CTK-013, 19-uu-timed.sh; engines native, base, ctkc-base, …)
#   ctk014-kernels.json          kernels on uu again (16-ko-time.sh: native, ours, ctkc, ctkc-ic, the knockouts)
#   s6-run1.json s6-run2.json    kernels on the GB10 (CTK-012, aarch64: native, ours)
#   p4-board.md                  the board table of apps/c/README.md ("On the board", CTK-008 C3)
#   rv32-gap3.json               gap 3 on the P4 cycle model (CTK-014 30-rv32-gap3.ts)
#   perf-sqlite-lua-922de64.json SQLite and Lua on uu (CTK-011)
#   quickjs-wall.tsv             QuickJS on uu (CTK-011 quickjs-timing-20261206-144055/wall.tsv)
#   ctk014-rw-base.json          CoreMark, Lua, SQLite, QuickJS, zlib on uu (20-rw.sh time)
#   rw-prof-compare.json         the same, instructions under callgrind (22-prof-compare.py)
#   harness-timings.json         CoreMark, Embench, zlib on uu (ctk-011/harness 43e9fe5, diary Step 9's JSON)
#   python3 -I 02-inventory.py INPUTS_DIR OUT_STEM        → OUT_STEM.json, OUT_STEM.md
import json, math, os, re, statistics, sys

inp, stem = sys.argv[1], sys.argv[2]
P = lambda f: os.path.join(inp, f)
have = lambda f: os.path.exists(P(f))
load = lambda f: json.load(open(P(f))) if have(f) else None
geo = lambda xs: math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else None
r3 = lambda x: None if x is None else round(x, 3)
KERNELS = ['fib', 'sieve', 'matmul', 'nbody', 'mandelbrot', 'fannkuch', 'sha256', 'chacha20', 'crc32', 'quicksort', 'xorshift64', 'jacobi2d', 'binary_trees']
inv = {'kernels': {k: {} for k in KERNELS}, 'realworld': {}, 'sources': {}}

def engines_median(files):
    """median over runs of each (benchmark, engine)'s median time"""
    t = {}
    for f in files:
        for b in load(f)['benchmarks']:
            for e, r in b['engines'].items():
                if 'median_ns' in r: t.setdefault((b['name'], e), []).append(r['median_ns'])
    return {k: statistics.median(v) for k, v in t.items()}

# x86-64, CTK-013's three runs
runs = [f for f in ('ctk013-uu-1.json', 'ctk013-uu-2.json', 'ctk013-uu-3.json') if have(f)]
if runs:
    t = engines_median(runs)
    inv['sources']['x64'] = f'{", ".join(runs)} (uu, 19-uu-timed.sh, median of the runs\' medians)'
    for k in KERNELS:
        n = t.get((k, 'native'))
        if not n: continue
        d = inv['kernels'][k]
        d['x64 native ms'] = round(n / 1e6, 1)
        d['x64 ref/native'] = r3(t[(k, 'base')] / n)            # gap 2
        d['x64 ctkc/native'] = r3(t[(k, 'ctkc-base')] / n)
        d['x64 ctkc/ref'] = r3(t[(k, 'ctkc-base')] / t[(k, 'base')])  # gap 1
        d['x64 novec/native'] = r3(t[(k, 'native-novec')] / n)
        d['x64 best-ours/native'] = r3(min(v for (b, e), v in t.items() if b == k and e not in ('native', 'native-novec') and not e.startswith('ctkc')) / n)
j = load('ctk014-kernels.json')
if j:
    inv['sources']['x64 (CTK-014)'] = 'ctk014-kernels.json (uu, 16-ko-time.sh)'
    for k in KERNELS:
        r = j['ratioToNative'].get(k)
        if not r: continue
        d = inv['kernels'][k]
        for e, key in (('ours', 'x64-2 ref/native'), ('ctkc', 'x64-2 ctkc/native'), ('ctkc-ic', 'x64-2 ctkc-ic/native')):
            if e in r: d[key] = r[e]
        if 'ours' in r and 'ctkc' in r: d['x64-2 ctkc/ref'] = r3(r['ctkc'] / r['ours'])
# aarch64
runs = [f for f in ('s6-run1.json', 's6-run2.json') if have(f)]
if runs:
    t = engines_median(runs)
    inv['sources']['arm64'] = f'{", ".join(runs)} (CTK-012, GB10 Cortex-X925)'
    for k in KERNELS:
        if (k, 'native') in t and (k, 'ours') in t: inv['kernels'][k]['arm64 ref/native'] = r3(t[(k, 'ours')] / t[(k, 'native')])
# the P4 board (apps/c/README.md)
if have('p4-board.md'):
    inv['sources']['p4'] = 'p4-board.md (apps/c/README.md, CTK-008 C3: mcycle on the ESP32-P4, median of 5)'
    for line in open(P('p4-board.md')):
        c = [x.strip() for x in line.strip().strip('|').split('|')]
        if len(c) == 5 and c[0] in KERNELS:
            nat, ref, ct = float(c[1]), float(c[2]), float(c[3])
            d = inv['kernels'][c[0]]
            d['p4 ref/native-gcc'] = r3(ref / nat); d['p4 ctkc/ref'] = r3(ct / ref)
# gap 3 on the cycle model: rows (kernel, engine): a = clang -O2 rv32imafc, a-best = clang tuned for in-order cores,
# b = clang's wasm32 on our RV32 backend, c = ctk-c's
g3 = load('rv32-gap3.json')
if g3:
    inv['sources']['rv32 model'] = 'rv32-gap3.json (CTK-014 30-rv32-gap3.ts, packages/rv32 P4 cycle model, n = P4 n / 8)'
    cy = {(r['name'], r['engine']): r for r in g3['rows']}
    for k in KERNELS:
        a, b, c, ab = (cy.get((k, e)) for e in ('a', 'b', 'c', 'a-best'))
        if not (a and b and c): continue
        d = inv['kernels'][k]
        d['rv32 ref/clang-rv32 cycles'] = r3(b['cycles'] / a['cycles']); d['rv32 ctkc/clang-rv32 cycles'] = r3(c['cycles'] / a['cycles'])
        if ab: d['rv32 ref/clang-rv32-tuned cycles'] = r3(b['cycles'] / ab['cycles'])
        d['rv32 ref/clang-rv32 instret'] = r3(b['instret'] / a['instret'])

# real-world workloads, wall time on uu
rw = load('ctk014-rw-base.json')
if rw:
    inv['sources']['realworld x64'] = 'ctk014-rw-base.json (uu, 20-rw.sh time, the large commands)'
    for w, r in rw['workloads'].items():
        d = inv['realworld'].setdefault(w, {})
        g = r['gcc']['median']
        for b in ('clang', 'ref', 'ctkc'):
            if b in r: d[f'x64 {b}/gcc'] = r3(r[b]['median'] / g)
        if 'ref' in r and 'ctkc' in r: d['x64 ctkc/ref'] = r3(r['ctkc']['median'] / r['ref']['median'])
        if 'ref' in r and 'clang' in r: d['x64 ref/clang'] = r3(r['ref']['median'] / r['clang']['median'])
j = load('perf-sqlite-lua-922de64.json')
if j:
    inv['sources']['realworld x64 (CTK-011)'] = 'perf-sqlite-lua-922de64.json (uu, CTK-011)'
    for w, r in j['workloads'].items():
        d = inv['realworld'].setdefault(w, {})
        ct = r.get('ctk-c-nothrow') or r.get('ctk-c')
        if 'wasm-clang' in r and ct: d['x64 ctkc/ref (CTK-011)'] = r3(ct['median'] / r['wasm-clang']['median'])
        if 'wasm-clang' in r and 'clang' in r: d['x64 ref/clang (CTK-011)'] = r3(r['wasm-clang']['median'] / r['clang']['median'])
if have('quickjs-wall.tsv'):
    inv['sources']['quickjs x64 (CTK-011)'] = 'quickjs-wall.tsv (uu, CTK-011 quickjs-timing-20261206-144055)'
    t = {}
    for line in open(P('quickjs-wall.tsv')):
        b, r, what, ms, rc = line.split('\t'); t.setdefault((what, b), []).append(int(ms))
    for what in ('microbench', 'toolkit'):
        m = {b: statistics.median(v) for (w, b), v in t.items() if w == what}
        d = inv['realworld'].setdefault(f'quickjs-{what}', {})
        if 'ref' in m and 'ctkc' in m: d['x64 ctkc/ref (CTK-011)'] = r3(m['ctkc'] / m['ref'])
        if 'ref' in m and 'clang' in m: d['x64 ref/clang (CTK-011)'] = r3(m['ref'] / m['clang'])
j = load('rw-prof-compare.json')
if j:
    inv['sources']['realworld Ir'] = 'rw-prof-compare.json (uu, callgrind Ir of the small commands, 22-prof-compare.py)'
    for w, r in j.items():
        d = inv['realworld'].setdefault(w, {}); tt = r['totals']
        d['Ir ctkc/ref'] = r['ctkc_over_ref']
        if 'clang' in tt: d['Ir ref/clang'] = r3(tt['ref'] / tt['clang'])

# the harness's timings (ctk-011/harness 43e9fe5, `realworld.ts time`, uu CPU 15, median of 5): CoreMark, Embench, zlib
h = load('harness-timings.json')
if h:
    inv['sources']['harness x64'] = 'harness-timings.json (ctk-011/harness 43e9fe5 diary Step 9, realworld.ts time, uu CPU 15, median of 5, CPU_MHZ=2000)'
    t = {(r['program'], r['build']): r['median'] for r in h if r.get('median')}
    for prog in dict.fromkeys(r['program'] for r in h):
        g, c, ref, ct = (t.get((prog, b)) for b in ('gcc', 'clang', 'clang-wasm', 'ctk-c'))
        d = inv['realworld'].setdefault('harness ' + prog.replace('coremark-2k-performance', 'coremark'), {})
        if g and c: d['x64 clang/gcc'] = r3(c / g)
        if g and ref: d['x64 ref/gcc'] = r3(ref / g)
        if g and ct: d['x64 ctkc/gcc'] = r3(ct / g)
        if ref and ct: d['x64 ctkc/ref'] = r3(ct / ref)
        if ref and c: d['x64 ref/clang'] = r3(ref / c)

# geomeans and the tables
def table(rows, title):
    cols = list(dict.fromkeys(c for r in rows.values() for c in r))
    out = [f'### {title}', '', '| | ' + ' | '.join(cols) + ' |', '|---|' + '---:|' * len(cols)]
    for n, r in rows.items():
        out.append(f'| {n} | ' + ' | '.join('' if r.get(c) is None else (f'{r[c]:.3f}' if isinstance(r[c], float) and c != 'x64 native ms' else str(r[c])) for c in cols) + ' |')
    gm = {c: geo([r[c] for r in rows.values() if isinstance(r.get(c), (int, float)) and r[c] > 0]) for c in cols if c != 'x64 native ms'}
    out.append('| **geomean** | ' + ' | '.join('' if gm.get(c) is None else f'**{gm[c]:.3f}**' for c in cols) + ' |')
    return out, {c: r3(v) for c, v in gm.items()}
md = ['Ratios: lower is better for us; 1.000 = parity. ref = clang -O2 wasm32 on our backend; ctkc = ctk-c on our backend.', '']
o, inv['kernelsGeomean'] = table(inv['kernels'], 'Kernels (13)'); md += o + ['']
o, inv['realworldGeomean'] = table(inv['realworld'], 'Real-world workloads'); md += o + ['']
md += ['Sources:', ''] + [f'- {k}: {v}' for k, v in inv['sources'].items()]
json.dump(inv, open(stem + '.json', 'w'), indent=1)
open(stem + '.md', 'w').write('\n'.join(md) + '\n')
print('\n'.join(md))
