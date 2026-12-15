"""Prepare print copies with readable chapter names, without changing ticket files."""
from pathlib import Path
import sys

chapters = [
    ("ROADMAP", "Roadmap and release criteria"),
    ("007", "Symbol identity and definitions"),
    ("008", "The heap and collection"),
    ("009", "Reading and printing"),
    ("010", "Lexical analysis and closure plans"),
    ("011", "The interactive bytecode machine"),
    ("RET1", "Review of closure storage"),
    ("RET2", "Guarded native arithmetic"),
]
root = Path(__file__).resolve().parents[2]
dest = Path(sys.argv[1])
dest.mkdir(parents=True, exist_ok=True)
for i, (ticket, title) in enumerate(chapters, 1):
    guide, = root.glob(f"CTK-CL-{ticket}--*/design-doc/01-*.md")
    source = guide.read_text()
    assert source.startswith("---\n")
    body = source.split("\n---\n", 1)[1].strip()
    assert body.startswith("# ")
    path = dest / f"{i}. {title}.md"
    path.write_text(f"**CTK-CL-{ticket}**\n\n" + body + "\n")
    print(path.name)
