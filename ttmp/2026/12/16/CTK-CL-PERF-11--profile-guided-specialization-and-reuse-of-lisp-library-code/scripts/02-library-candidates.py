"""Read a PERF-08 census, keeping lambda ids qualified by the exact image and ordinal.

Use the adjacent PERF-08 directory, or pass that ticket directory explicitly
while the workers are in separate worktrees. No workers are started here.
"""
from pathlib import Path
import json
import runpy
import sys

if len(sys.argv) > 1:
    evidence = Path(sys.argv[1])
else:
    evidence, = Path(__file__).resolve().parents[2].glob("CTK-CL-PERF-08--*")

reader = runpy.run_path(str(evidence / "scripts/02-read.py"))
data, _ = reader["read"](evidence / "sources/01-census-x64.txt")
vm, = [worker for worker in data["study"] if worker["engine"] == "vm"]
block = reader["requests"](vm)
work = block["after"]["profile"]
rows = work["rows"]
assert sum(r["vm"] for r in rows) == work["vm"]
assert sum(r["entries"] for r in rows) == work["entries"]
print("image\tprogram\tid\tfile\tstart\tentries\tvm\tvm_per_entry\tdirect\thost")
for row in sorted(rows, key=lambda r: -r["vm"]):
    if row["program"] is None:
        continue
    span = row["span"]
    def counts(kind):
        return json.dumps(row[kind], sort_keys=True, separators=(",", ":"))
    print(vm["image"], row["program"], row["id"], span["file"], span["start"],
          row["entries"], row["vm"], f'{row["vm"]/row["entries"]:.4f}',
          counts("direct"), counts("host"), sep="\t")
