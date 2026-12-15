"""Compare identical array workloads from two Gate timing requests on uu."""
import csv
import json
from pathlib import Path
from statistics import median
import sys

sources = Path(__file__).resolve().parent.parent / "sources"

def read(label):
    path = sources / f"cl-arrays-{label}.jsonl"
    return [json.loads(line) for line in path.read_text().splitlines()]

before, after = map(read, sys.argv[1:] or ["baseline", "bulk-retry"])
assert before and len(before) == len(after)
for left, right in zip(before, after):
    for key in "name count sum copied capacity".split():
        assert left[key] == right[key], (left, right)
report = csv.writer(sys.stdout, lineterminator="\n")
report.writerow("case operations checksum copies capacity before_ms after_ms delta_percent before_range_ms after_range_ms".split())
for key in dict.fromkeys(row["name"] for row in before):
    row = next(x for x in before if x["name"] == key)
    a, b = [[x["ms"] for x in group if x["name"] == key] for group in (before, after)]
    report.writerow([key, row["count"], row["sum"], row["copied"], row["capacity"],
                     round(median(a), 2), round(median(b), 2), round(100 * (median(b) / median(a) - 1), 1),
                     *(f"{min(xs):.2f}-{max(xs):.2f}" for xs in (a, b))])
