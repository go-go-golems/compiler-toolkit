"""Extract public test names and result summaries from a completed cl/vm-oracle job."""
import csv
import json
from collections import Counter
from pathlib import Path
import sys

log = Path(sys.argv[1]).read_text()
output = Path(sys.argv[2])
ledger = log.split("VM-LEDGER-BEGIN\n", 1)[1].split("\nVM-LEDGER-END", 1)[0]
summary = json.loads(log.split("VM-SUMMARY ", 1)[1].splitlines()[0])
rows = list(csv.DictReader(ledger.splitlines(), delimiter="\t"))
assert len(rows) == len(set(r["name"] for r in rows)) == summary["selected"]
assert Counter(r["outcome"] for r in rows) == summary["outcomes"]
output.with_suffix(".tsv").write_text(ledger + "\n")
output.with_suffix(".json").write_text(json.dumps(summary, indent=2) + "\n")
print(summary["groups"], summary["disagreements"])
