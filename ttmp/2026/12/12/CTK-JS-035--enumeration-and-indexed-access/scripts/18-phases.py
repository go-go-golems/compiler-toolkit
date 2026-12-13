"""Summarize the two renderElement compilations without retaining machine addresses."""
from collections import Counter
from pathlib import Path
import json
import re

work = Path(__file__).resolve().parent / "work/v8-switch"
def clean(text):
    return re.sub(r'0x[0-9a-f]{9,}', '<addr>', text)

def inputs(phase):
    graph = phase["data"]
    nodes = {n["id"]: n for n in graph["nodes"] if n["live"]}
    args = {i: [] for i in nodes}
    for e in sorted(graph["edges"], key=lambda e: e["index"]):
        if e["type"] == "value" and e["target"] in args:
            args[e["target"]].append(e["source"])
    return nodes, args

for line in (work / "events.txt").read_text().splitlines():
    if "renderElement" in line or line.startswith("51078 "):
        print(clean(line))
for path in sorted(work.glob("turbo-renderElement-*.json"), key=lambda p: int(p.stem.split("-")[-1])):
    data = json.loads(path.read_text())
    print("\n", path.name)
    phases = [p for p in data["phases"] if p["type"] == "graph"]
    bc = data["bytecodeSources"]["-1"]["bytecodeSource"]["data"]
    offsets = [i["offset"] for i in bc if re.match(r"TestEqualStrict .*\[175\]", i["disassembly"])]
    first, _ = inputs(phases[0])
    tests = {n["origin"]["bytecodePosition"]: i for i, n in first.items()
             if n["opcode"] == "JSStrictEqual" and "#175)" in n["label"]}
    assert sorted(tests) == offsets and len(tests) == 21
    site, = [i for i, n in first.items() if n.get("origin", {}).get("bytecodePosition") == 1386
             and n["opcode"] in ("Deoptimize", "JSLoadNamed")]
    print("1386", site, clean(first[site]["label"]))
    print("inline_id function parent_id")
    for i, x in data["inlinings"].items():
        print(i, data["sources"][str(x["sourceId"])]["functionName"], x["inliningPosition"]["inliningId"])
    keys = ["CheckInternalizedString", "CheckMaps", "LoadField", "Allocate"]
    print("phase", *keys, "first_arm first_value_inputs")
    for p in phases:
        nodes, args = inputs(p)
        counts = Counter(n["opcode"] for n in nodes.values())
        arm = tests[offsets[0]]
        print(p["name"], *(counts[k] for k in keys), nodes[arm]["label"], args[arm])
        if p["name"] in ("V8.TFTypedLowering", "V8.TFLoadElimination"):
            print("distinct first operands", len({args[i][0] for i in tests.values()}))
    for i, n in nodes.items():
        if i == site or n.get("origin", {}).get("nodeId") == site:
            print("1386 final", i, clean(n["label"]), n["origin"])
    print("offset node opcode input literal")
    guards = set()
    for offset in offsets:
        i = tests[offset]
        guard, constant = args[i]
        assert nodes[i]["opcode"] == "Word64Equal" and nodes[guard]["opcode"] == "CheckInternalizedString"
        guards.add(guard)
        print(offset, i, nodes[i]["opcode"], guard, clean(nodes[constant]["label"]))
    shared, = guards
    for i, ins in args.items():
        if shared in ins and i not in tests.values():
            print("other use", i, nodes[i]["label"], ins, nodes[i].get("sourcePosition"))
    asm = next(p for p in data["phases"] if p["type"] == "disassembly")["data"].splitlines()
    start = next(i for i, line in enumerate(asm) if "#title>" in line)
    print("x64 code offsets")
    for line in asm[start-5:start+9]:
        parts = line.split(None, 3)
        print(parts[1], clean(parts[-1]))
