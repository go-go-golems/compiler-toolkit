"""Recompute per-rotation exposure and paired cost on archived PERF-07 data.

No test or benchmark runs here. Input is the unmodified 50-workers.tsv.
"""
import csv
from pathlib import Path
from statistics import median

source, = Path(__file__).resolve().parents[2].glob("CTK-CL-PERF-07--*/sources/50-workers.tsv")
rotations = {}
with source.open() as stream:
    for row in csv.DictReader(stream, delimiter="\t"):
        if row["command"] == "REPORT":
            arms = rotations.setdefault(int(row["rotation"]), {})
            assert row["engine"] not in arms
            arms[row["engine"]] = row

print("arm\trotation\tvm_removed\tremoved_percent\tinvokes\tvm_removed_per_invoke\tmedian_delta_us")
for engine in ("entry", "group"):
    deltas = []
    for i, arms in sorted(rotations.items()):
        vm, variant = arms["vm"], arms[engine]
        assert vm["n"] == variant["n"]
        total = float(vm["instructions_per_request"])
        saved = total - float(variant["instructions_per_request"])
        invokes = float(variant["invokes_per_request"])
        delta = float(variant["median_us"]) - float(vm["median_us"])
        deltas.append(delta)
        print(f"{engine}\t{i}\t{saved:g}\t{100*saved/total:.4f}\t{invokes:g}\t{saved/invokes:.4f}\t{delta:.4f}")
    print(f"{engine}\tpaired_median\t-\t-\t-\t-\t{median(deltas):.4f}")
