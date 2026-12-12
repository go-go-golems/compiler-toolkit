"""14-timing-compare.py RESULTS.json — CTK-JS-022: r4464's A/B from its JS CSV: per workload the run times of node,
ours-pgo-no-osr (before) and ours-pgo (after), after/before and each over node, and the geometric means of the kernels
and of the programs. python3 -I scripts/14-timing-compare.py sources/timing/js022-osr-ab.js.csv"""
import csv, math, sys
PROGRAMS = {'richards','deltablue','navier-stokes','splay','crypto','acorn-parse','react-ssr','semver-many','picomatch-many','cookie-many'}
rows = list(csv.DictReader(open(sys.argv[1])))
print('columns:', ', '.join(rows[0]), file=sys.stderr)
run = {}
for r in rows: run[(r['workload'].split('/')[-1], r['build'])] = float(r['run_ms'] or 'nan')
gm = lambda xs: math.exp(sum(map(math.log, xs)) / len(xs))
names = [w for w, b in run if b == 'node' and w != 'startup']
for title, ws in (('kernels', [w for w in names if w not in PROGRAMS]), ('programs', [w for w in names if w in PROGRAMS])):
    print(f'\n| {title} | node ms | before ms | after ms | after/before | before/node | after/node |\n|---|---:|---:|---:|---:|---:|---:|')
    R = []
    for w in ws:
        n, b, a = (run[(w, k)] for k in ('node', 'ours-pgo-no-osr', 'ours-pgo'))
        R.append((a / b, b / n, a / n)); print(f'| {w} | {n:.1f} | {b:.1f} | {a:.1f} | {a/b:.3f} | {b/n:.2f} | {a/n:.2f} |')
    print(f'| **geomean ({len(ws)})** | | | | **{gm([r[0] for r in R]):.3f}** | {gm([r[1] for r in R]):.2f} | {gm([r[2] for r in R]):.2f} |')
