"""Save public observations from a completed cl/coverage job log, excluding raw expressions."""
import csv
import json
from pathlib import Path
import sys

log, output = map(Path, sys.argv[1:])
text = log.read_text()
summary = json.loads(text.split("\nSUMMARY ", 1)[1].splitlines()[0])
ledger, end, _ = text.split("\nLEDGER-BEGIN\n", 1)[1].partition("\nLEDGER-END\n")
rows = list(csv.DictReader(ledger.splitlines(), delimiter="\t"))
if not end or len(rows) != summary["registered"] or len({r["name"] for r in rows}) != len(rows):
    raise ValueError("incomplete inventory")
output.mkdir(parents=True, exist_ok=True)
(output / "inventory.tsv").write_text(ledger + "\n")
(output / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
print(summary["statuses"], summary["classification"])
