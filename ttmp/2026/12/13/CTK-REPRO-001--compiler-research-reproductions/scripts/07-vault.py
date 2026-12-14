"""Print the vault note from this ticket. Pass the vault root to verify wiki targets."""
from pathlib import Path
import re
import sys

import yaml

ticket = Path(__file__).resolve().parents[1]
source, = (ticket / "reference").glob("01-*.md")
_, meta, text = source.read_text().split("---\n", 2)
title = yaml.safe_load(meta)["Title"]
for name in re.findall(r"\[\[([^\]]+)\]\]", text):
    assert any(f.stem == name for f in (Path(sys.argv[1]) / "Projects").rglob("*.md")), name

front = f"""---
title: "{title}"
aliases: ["CTK-REPRO-001 project report", "Five compiler research reproductions"]
type: project-report
created: 2026-12-13
date: 2026-12-13
project: compiler-toolkit
repo: /home/manuel/code/wesen/go-go-golems/compiler-toolkit
tickets: [CTK-REPRO-001, CTK-AUTOMATA-001, CTK-NANOPASS-001, CTK-MK-001, CTK-HALIDE-001, CTK-EGRAPH-001]
tags: [project, compiler-toolkit, compilers, scheme, typescript, optimization]
status: complete
---
"""
assert yaml.safe_load(front.split("---\n")[1])["title"] == title
assert text.startswith("\n# " + title + "\n")
sys.stdout.write(front + text)
