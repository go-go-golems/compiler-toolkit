"""Measure text coverage against the last committed cons-cell inventory."""
import csv
import json
from collections import Counter
from pathlib import Path

ticket = Path(__file__).resolve().parents[1]


def load(directory):
    with (directory / "sources/inventory.tsv").open() as stream:
        return {r["name"]: r for r in csv.DictReader(stream, delimiter="\t")}


before = load(ticket.parent / "CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp")
after = load(ticket)
if before.keys() != after.keys():
    raise ValueError("registry names changed")


def counts(items):
    return dict(Counter(items).most_common())


new = [k for k in before if before[k]["status"] == "blocked" and after[k]["status"].startswith("verified")]
isolated = [k for k, r in before.items()
            if r["origin"] == "original" and r["status"] == "blocked" and r["feature_hints"] == "strings"]
print(json.dumps({
    "transitions": counts(before[k]["status"] + " -> " + after[k]["status"] for k in before),
    "newDirectByChapter": counts(after[k]["chapter"] for k in new if after[k]["status"] == "verified"),
    "newAssistedByChapter": counts(after[k]["chapter"] for k in new if after[k]["status"] == "verified-with-helper"),
    "firstBlockerBefore": counts(before[k]["first_blocker"] for k in new),
    "isolatedTextOriginals": counts(after[k]["status"] for k in isolated),
    "remainingIsolatedBlockers": counts(after[k]["first_blocker"] for k in isolated if after[k]["status"] == "blocked"),
}, indent=2))
