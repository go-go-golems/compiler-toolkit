"""Cross-check numerical claims in the project report against the gate receipts."""
from pathlib import Path
import base64
import gzip
import hashlib
import json
import re

ticket = Path(__file__).resolve().parents[1]
sources = ticket / "sources"
article = next((ticket / "reference").glob("01-*.md")).read_text()
captures = (sources / "01-uu.txt").read_text()
restores = (sources / "02-bling.txt").read_text()
orders = (sources / "03-orders.txt").read_text()
digest = lambda b: hashlib.sha256(b).hexdigest()
prefix = lambda text, label: [json.loads(line.split(label, 1)[1]) for line in text.splitlines() if label in line]
bundle = json.loads(gzip.decompress(base64.b64decode(captures.split("COURIER_BUNDLE ")[1])))
restored = prefix(restores, "RESTORE ")
inputs = prefix(captures, "CAPTURE ")
assert len(bundle) == len(restored) == len(inputs) == 2
assert len({r["incarnation"] for r in restored}) == 2
blocks = [json.loads(b) for b in re.findall(r"```json\n(.*?)\n```", article, re.S)]
for entry, receipt, capture in zip(bundle, restored, inputs):
    header = entry["header"]
    assert header == capture
    assert header["arch"] == "x64" and receipt["arch"] == "arm64"
    assert header["bytes"] == 238 and header["request"] == 3
    assert header["revision"].startswith("1c3002d")
    for field in ("mode", "revision", "incarnation", "image"):
        assert header[field] == receipt[field]
    for field in ("incarnation", "image", "program"):
        assert header[field] in article
    records = entry["records"]
    assert digest(records[0]["program"].encode()) == header["program"]
    image = base64.b64decode(records[-1]["image"]["$bytes"])
    assert digest(image) == header["image"] and len(image) == header["bytes"]
    assert json.loads(image) == blocks[0]
    assert receipt["generation"] == {"restart": 3, "move": 2}[header["mode"]]
    assert receipt["requests"] == 27 and receipt["output"] == "........\n12 244\n"
runs = prefix(orders, "ORDER ")
assert {(r["first"], r["late"]) for r in runs} == {(k, late) for k in ("plain", "stopping") for late in (True, False)}
for run, state in zip(runs, prefix(orders, "MIDDLE "), strict=True):
    assert run["result"] == (505 if run["late"] else 495) and run["stops"] == 3
    assert state["frames"] == blocks[2 if run["late"] else 1]
assert article.count("```") % 2 == 0
print("Both transfers, the image, four build orders, and the Markdown fences agree.")
