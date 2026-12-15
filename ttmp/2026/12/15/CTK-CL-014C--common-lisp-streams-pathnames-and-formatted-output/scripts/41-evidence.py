"""Publish the value-level evidence without redistributing application inputs."""
from collections import Counter
import json
from pathlib import Path
import sys

folder = Path(__file__).resolve().parent.parent
source = folder / "sources"
records = [s for s in Path(sys.argv[1]).read_text().splitlines() if s.startswith(("RESULT\t", "SUMMARY ", "CHAPTER ", "REFERENCE "))]
rows = [s.split("\t", 1)[1] for s in records if s.startswith("RESULT\t")]
summary = json.loads(next(s for s in records if s.startswith("SUMMARY ")).split(" ",1)[1])
approved = {s.split("\t")[0] for s in (folder / "scripts/40-reviewed.tsv").read_text().splitlines() if s.endswith("\texecute")}
assert len(rows) == len(approved) == summary["allMatched"]
assert {row.split("\t")[0] for row in rows} == approved
assert all(len(row.split("\t")) == 8 and row.split("\t")[4] == "match" for row in rows)
header = "id\tchapter\thistory\tfixtures\toutcome\tdetail\texpected\tvm\n"
(source / "40-results.tsv").write_text(header + "\n".join(rows) + "\n")
counts = Counter((c.split("\t")[1], c.split("\t")[2]) for c in rows)
details = [s for s in records if not s.startswith("RESULT\t")]
for chapter in sorted({c for c, _ in counts}):
    details.append(chapter + " " + " ".join(k + "=" + str(counts[chapter,k]) for k in ["prior","new","upstream-only"]))
(source / "40-summary.txt").write_text("\n".join(details) + "\n")
print("\n".join(details))
