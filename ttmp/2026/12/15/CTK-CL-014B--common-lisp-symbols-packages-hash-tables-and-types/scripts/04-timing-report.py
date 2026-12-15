"""Reduce the paired uu table-lifecycle observations to descriptive statistics."""
import csv
import json
from pathlib import Path
from statistics import median
import sys

sources = Path(__file__).resolve().parent.parent / "sources"
label = sys.argv[1] if len(sys.argv) > 1 else "03-hash-lifecycle"
rows = [json.loads(line) for line in (sources / f"{label}.jsonl").read_text().splitlines()]
assert len(set(r["commit"] for r in rows)) == 1
assert {r["test"] for r in rows} == {"EQ", "EQL", "EQUAL", "EQUALP"}
assert len({(r["count"], r["sum"]) for r in rows}) == 1
report = csv.writer(sys.stdout, lineterminator="\n")
report.writerow("test keys checksum policy resizes buckets occupied longest allocations collections samples median_ms range_ms median_delta_percent ranges_overlap".split())
for test in dict.fromkeys(r["test"] for r in rows):
    groups = [[r for r in rows if r["test"] == test and r["hint"] == hint] for hint in (False, True)]
    for group in groups:
        assert [r["round"] for r in group] == [0, 1, 2, 3]
    a, b = [[r["ms"] for r in group] for group in groups]
    overlap = max(min(a), min(b)) <= min(max(a), max(b))
    delta = round(100 * (median(b) / median(a) - 1), 1)
    for policy, group, times in zip(("default", "hint"), groups, (a, b)):
        first = group[0]
        report.writerow([test, first["count"], first["sum"], policy,
                         first["resizes"], first["size"], first["occupied"], first["longest"],
                         "/".join(str(x["allocations"]) for x in group),
                         "/".join(str(x["collections"]) for x in group), len(times),
                         round(median(times), 3), f"{min(times):.3f}-{max(times):.3f}",
                         delta if policy == "hint" else "", overlap])
