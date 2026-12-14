"""Summarize name-matched changes between the two checked-in inventories."""
from collections import Counter
import csv
import json
from pathlib import Path

ticket = Path(__file__).resolve().parents[1]
baseline = ticket.parent / "CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry"


def rows(directory):
    with (directory / "sources/inventory.tsv").open() as stream:
        return {r["name"]: r for r in csv.DictReader(stream, delimiter="\t")}


before = rows(baseline)
after = rows(ticket)
if before.keys() != after.keys():
    raise ValueError("different populations")


def count(items):
    return dict(Counter(items).most_common())


new = [name for name, row in after.items()
       if row["status"].startswith("verified") and before[name]["status"] == "blocked"]
print(json.dumps({
    "transitions": count(before[k]["status"] + " -> " + after[k]["status"] for k in before),
    "newVerifiedByChapter": count(after[k]["chapter"] for k in new),
    "priorBlockers": count(before[k]["first_blocker"] for k in new),
    "priorListsOnly": count(after[k]["status"] for k in before if before[k]["origin"] == "original"
                             and before[k]["feature_hints"] == "lists" and before[k]["status"] == "blocked"),
    "newUsingHelpers": count(after[k]["provided_helpers"] for k in new),
}, indent=2))
