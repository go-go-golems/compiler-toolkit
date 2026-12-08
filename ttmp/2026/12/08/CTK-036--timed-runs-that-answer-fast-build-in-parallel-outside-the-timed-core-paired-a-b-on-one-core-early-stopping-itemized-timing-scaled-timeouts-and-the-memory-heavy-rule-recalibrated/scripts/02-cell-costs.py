#!/usr/bin/env python3
# 02-cell-costs.py — CTK-036: where a timed run's minutes go, from a tools/bench results file (ctk-bench/1). Read-only.
#
#   ssh manuel@uu.local python3 - ~/ctk-uu/results/eh-base-9f3b7f5.json < 02-cell-costs.py
#
# A kernel cell's round costs about (warmup + calls) × its median call plus the driver's start; a program cell's round
# is one run, its sample. Prints the rounds' measured seconds, the estimated seconds per round of kernels and of
# programs, per build, the most expensive cells, and each cell's spread (the noise a comparison has to beat).
import json
import sys

r = json.load(open(sys.argv[1]))
cfg = r["config"]
calls, warm = cfg["calls"], cfg["warmup"]
print(f"{r['label']}: {cfg['rounds']} rounds, {len(cfg['workloads'])} workloads x {len(cfg['builds'])} builds = {len(r['cells'])} cells; "
      f"started {r['started']}, finished {r['finished']}")
print("rounds (s):", [x["seconds"] for x in r["rounds"]], "clock MHz:", [x["clock_mhz"] for x in r["rounds"]])

cost = {}
for c in r["cells"]:
    if not c["samples"]:
        cost[(c["workload"], c["build"])] = 0.0
        continue
    med = c["median"] / 1e9
    cost[(c["workload"], c["build"])] = med * (calls + warm) if c["workload"].startswith("kernel/") else med

kern = sum(v for (w, _), v in cost.items() if w.startswith("kernel/"))
prog = sum(v for (w, _), v in cost.items() if not w.startswith("kernel/"))
print(f"estimated per round: kernels {kern:.0f} s, programs {prog:.0f} s, together {kern + prog:.0f} s (measured mean "
      f"{sum(x['seconds'] for x in r['rounds']) / len(r['rounds']):.0f} s; the rest is process starts and directories)")
for b in cfg["builds"]:
    print(f"  build {b}: {sum(v for (w, bb), v in cost.items() if bb == b):.0f} s per round")
print("most expensive cells per round:")
for (w, b), v in sorted(cost.items(), key=lambda x: -x[1])[:12]:
    print(f"  {w:40} {b:6} {v:6.1f} s")
measured = [c for c in r["cells"] if c["samples"]]
print("cells by spread: " + ", ".join(f"> {p} %: {sum(1 for c in measured if c['spread'] > p / 100)}" for p in (1, 2, 5, 10))
      + f" (of {len(measured)} measured; {len(r['cells']) - len(measured)} without samples)")
print("spread (max-min)/median per cell, by build:")
for b in cfg["builds"]:
    sp = sorted((c["spread"], c["workload"]) for c in r["cells"] if c["build"] == b and c["samples"])
    if not sp:
        continue
    mid = sp[len(sp) // 2][0]
    print(f"  {b}: median spread {100 * mid:.1f} %, largest {', '.join(f'{w} {100 * s:.1f} %' for s, w in sp[-4:])}")
