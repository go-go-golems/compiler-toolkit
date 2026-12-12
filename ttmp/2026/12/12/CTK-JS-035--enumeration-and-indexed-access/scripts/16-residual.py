"""Read existing captures only. Run from anywhere in the measured worktree."""
from pathlib import Path
from collections import Counter
import gzip
import json
import runpy
import sys

ticket = Path(__file__).resolve().parents[1]
month = ticket.parents[1]
old = next(month.glob("11/CTK-JS-023--*/scripts"))
pin = old / "pinned"
stages = next(month.glob("12/CTK-JS-029--*/scripts/work/compare/after/stages.json.gz"))
combined = ticket / "scripts/work/indexed+dispatch+output+scan"
# 07-cost.py consumes positional arguments at top level.
sys.argv = sys.argv[:1]
own, calls, cost = runpy.run_path(str(old / "07-cost.py"))["costs"](str(combined))
print("combined self total", sum(own.values()))
for name in ["renderElement#direct", "retryNode#direct", "renderNode#direct", "flushSubtree#direct",
             "GenericStrictEqual", "SortedDictionaryEntries", "GetProperty", "CallFunction",
             "LoadICMiss", "UpdateLoadIC", "GrowFastElements"]:
    print("self", name, own[name])
print("combined edges: caller callee calls inclusive_Ir")
for target in ["GenericStrictEqual", "LoadICMiss", "FillMapCell", "GetProperty", "SSREnumerate",
               "OwnPropertyKeys", "SortedDictionaryEntries", "AllocateJSArray", "GrowFastElements",
               "CollectGarbage", "SSROutputPush", "SSRScanHTML"]:
    edges = [e for e in calls if e[1] == target]
    print("all_callers", target, sum(calls[e] for e in edges))
    for e in sorted(edges, key=lambda e: -calls[e])[:5]:
        print(*e, calls[e], cost[e])

# The site breakdown is from a separate executable. Never match addresses across images.
with gzip.open(stages) as f:
    data = json.load(f)
key = "renderElement#2ad511063387"
function = next(f for f in data["functions"] if f["key"] == key)
profile = json.loads((pin / "react-ssr.json").read_text())["functions"][key]
print("029 slot 175", profile["slots"]["175"])
sites = [key + "@" + str(i["offset"]) for i in function["instructions"]
         if i["text"].startswith("TestEqualStrict ") and i["text"].endswith("[175]")]
def ops(track):
    return next(s["ops"] for s in reversed(data["stages"]) if s["fn"] == key and s["track"] == track)
tjs = ops("tjs")
print("029 handlers", sum(x["op"] == "catch_branch" for x in tjs))
defs = {x["ref"]: x["label"] for x in tjs}
counts, instructions = Counter(), Counter()
for x in ops("native"):
    attrs = x["attrs"]
    if attrs.get("target") == "GenericStrictEqual" and attrs["caller"] == "renderElement#direct":
        counts[x.get("site")] += attrs["calls"]
        instructions[x.get("site")] += attrs["inclusiveIr"]
print("029 by site: offset subject literal calls inclusive_Ir")
for site in sites:
    compare = next(o for o in tjs if o.get("site") == site and o["op"] == "generic_compare")
    subject, literal = compare["args"]
    print(site.split("@")[1], subject, defs[literal].split("string_constant ")[1], counts[site], instructions[site])
print("029 switch", sum(counts[s] for s in sites), sum(instructions[s] for s in sites))
print("029 caller", sum(counts.values()), sum(instructions.values()))
print("023 Node trace: line and event")
for i, line in enumerate((pin / "react-ssr200.trace").read_text().splitlines(), 1):
    if any("JSFunction " + name + " " in line for name in ["renderElement", "retryNode", "renderNode"]):
        if "completed optimizing" in line or "deopt-eager" in line:
            print(i, line)
