#!/usr/bin/env python3
# 12-integration-compare.py — CTK-JS-017 integration: before (80a7cd2) against after (874cfa6), per workload and build.
#
#   python3 -I scripts/12-integration-compare.py REF BUILDS BEFORE.json[,MORE.json] AFTER.json[,MORE.json]
#   e.g. python3 -I scripts/12-integration-compare.py node ours,ours-pgo,ours-wasm,ours-pgo-wasm \
#          sources/integration/timing/js017i-before-k.json sources/integration/timing/js017i-after-k.json
#        python3 -I scripts/12-integration-compare.py clang ours,ctkc …/js017i-c-before.json …/js017i-c-after.json
#
# Reads tools/bench's or tools/bench-js's JSON (ctk-bench/1: cells with the median wall time of a process in ns,
# `noisy` when the rounds spread over 10 % of the median); several files per side are merged (a run split in parts).
# Prints a Markdown table, one row per workload: for each build, "before → after ms (after ÷ before)", `~` marking a
# noisy cell; then each build's ratio to REF (the same run's REF cell) before → after. Last rows: the geometric mean of
# after ÷ before per build, and of the ratio to REF before and after, over the workloads every column has.
import json, math, sys

ref, builds, before, after = sys.argv[1], sys.argv[2].split(','), sys.argv[3], sys.argv[4]


def load(paths):
    cells = {}
    for p in paths.split(','):
        for c in json.load(open(p))['cells']:
            cells[(c['workload'], c['build'])] = c
    return cells


def ms(c):
    return c['median'] / 1e6


def fmt(x):
    return f'{x:.0f}' if x >= 100 else f'{x:.1f}' if x >= 10 else f'{x:.2f}'


def geo(xs):
    return math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else float('nan')


b, a = load(before), load(after)
ok = lambda c: c is not None and c.get('ok') and c['median'] > 0
workloads = sorted({w for (w, x) in a if w != 'js/startup' and (w, ref) in a})
change = {x: [] for x in builds}
rel_b = {x: [] for x in builds}
rel_a = {x: [] for x in builds}
print('| workload | ' + ' | '.join(f'{x} ms before → after (×)' for x in builds) + ' | ' + ' | '.join(f'{x} ÷ {ref}' for x in builds) + ' |')
print('|---|' + '---:|' * (2 * len(builds)))
for w in workloads:
    rb, ra = b.get((w, ref)), a.get((w, ref))
    row, rel = [], []
    for x in builds:
        cb, ca = b.get((w, x)), a.get((w, x))
        if not (ok(cb) and ok(ca)):
            row.append('–')
            rel.append('–')
            continue
        mb, ma = ms(cb), ms(ca)
        row.append(f"{fmt(mb)}{'~' if cb['noisy'] else ''} → {fmt(ma)}{'~' if ca['noisy'] else ''} ({ma / mb:.2f})")
        change[x].append(ma / mb)
        if ok(rb) and ok(ra):
            qb, qa = mb / ms(rb), ma / ms(ra)
            rel.append(f'{qb:.2f} → {qa:.2f}')
            rel_b[x].append(qb)
            rel_a[x].append(qa)
        else:
            rel.append('–')
    print(f'| {w} | ' + ' | '.join(row) + ' | ' + ' | '.join(rel) + ' |')
print('| geometric mean | ' + ' | '.join(f'{geo(change[x]):.3f} ({len(change[x])})' for x in builds) + ' | '
      + ' | '.join(f'{geo(rel_b[x]):.2f} → {geo(rel_a[x]):.2f}' for x in builds) + ' |')
nb = [ms(b[(w, ref)]) for w in workloads if ok(b.get((w, ref))) and ok(a.get((w, ref)))]
na = [ms(a[(w, ref)]) for w in workloads if ok(b.get((w, ref))) and ok(a.get((w, ref)))]
print(f'\n{ref} itself, after ÷ before (the runs\' conditions): {geo([y / x for x, y in zip(nb, na)]):.3f} over {len(nb)} workloads')
