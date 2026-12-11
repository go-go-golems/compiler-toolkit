#!/usr/bin/env python3
# 14-compile-time-counts.py — CTK-JS-017 integration: two `bench.ts compile-time` reports (their .md), per program and
# inline-cache mode: optimized mid values, machine values, .so bytes, compileMid and its allocate stage (ms), before → after.
#   python3 -I scripts/14-compile-time-counts.py BEFORE.md AFTER.md
# Each report's own header names its columns (a later compiler may add a stage column).
import sys

def table(p):
    lines = [l for l in open(p) if l.startswith('| ')]
    hdr = [h.strip() for h in lines[0].strip().strip('|').split('|')]
    out = {}
    for l in lines[1:]:
        c = [x.strip() for x in l.strip().strip('|').split('|')]
        if len(c) == len(hdr) and c[1] in ('on', 'off'):
            out[(c[0], c[1])] = dict(zip(hdr, c))
    return out

b, a = table(sys.argv[1]), table(sys.argv[2])
r = lambda x, y: f'{int(x):,} → {int(y):,} ({int(y) / int(x):.2f})'
print('| program | ics | mid values, optimized | machine values | .so bytes | compileMid ms | allocate ms |')
print('|---|---|---:|---:|---:|---:|---:|')
for k in a:
    if k not in b:
        continue
    x, y = b[k], a[k]
    vx, vy = (z['mid values (whole → optimized)'].split('→')[1].strip() for z in (x, y))
    print(f"| {k[0]} | {k[1]} | {r(vx, vy)} | {r(x['machine values'], y['machine values'])} | {r(x['.so bytes'], y['.so bytes'])} | "
          f"{r(x['compileMid'], y['compileMid'])} | {r(x['compileMid.allocate'], y['compileMid.allocate'])} |")
