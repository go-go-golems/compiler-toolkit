"""Inspect the two tickets together from the repository root."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import yaml

image = Path(__file__).resolve().parents[1]
logic = image.parent / "CTK-MK-002--fair-recursive-search-and-specialization-in-minikanren"
for d in [image, logic]:
    for f in sorted(d.rglob("*.md")):
        text = f.read_text()
        if text.startswith("---\n"):
            _, header, text = text.split("---\n", 2)
            meta = yaml.safe_load(header)
            assert meta["Ticket"] == d.name.split("--")[0], f
            for item in meta.get("RelatedFiles") or []:
                assert Path(item["Path"].removeprefix("repo://")).is_file(), (f, item)
        assert text.count("```") % 2 == 0, f
        for dest in re.findall(r"\]\(([^)]+)\)", text):
            if dest.startswith(("https:", "http:", "#")):
                continue
            assert (f.parent / dest.split("#")[0]).exists(), (f, dest)
        if f.parent.name == "design-doc":
            print(d.name, len(text.split()), "body words", hashlib.sha256(f.read_bytes()).hexdigest())
    subprocess.run(["docmgr", "doctor", "--ticket", d.name.split("--")[0]], check=True)

# The full-frame reference and route digest must stay the same through
# both orders and across the typed lowering correction.
for name in ("image", "search"):
    digests = set()
    for f in sorted((image/"sources").glob("depth-*.jsonl")):
        rows = [r for r in map(json.loads, f.read_text().splitlines()) if r["study"] == name]
        keys = [r.get("schedule", r.get("route")) for r in rows]
        assert keys == keys[::-1] and keys, f
        digests.update(r["digest"] for r in rows)
        print(f.name, name, [round(r["runMs"], 2) for r in rows])
    assert len(digests) == 1, (name, digests)
