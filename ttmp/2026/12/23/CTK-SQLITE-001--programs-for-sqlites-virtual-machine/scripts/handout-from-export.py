"""Make apps/sqlite/docs/handout.md from the Markdown export of the handout's document.

    python3 -I handout-from-export.py EXPORT.md apps/sqlite/docs/handout.md

The document has a drawing and a chart, which Markdown cannot hold, and a link to a page outside the repository. Here they
become a Mermaid diagram, a table, and nothing. Everything else is the document's text.
"""
import re
import sys

source, target = sys.argv[1:]
text = open(source, encoding='utf8').read()
for typed, plain in {'’': "'", '‘': "'", '“': '"', '”': '"', '\u00a0': ' '}.items():
    text = text.replace(typed, plain)


def once(pattern: str, by: str) -> None:
    global text
    text, n = re.subn(pattern, lambda _: by, text, flags=re.S)
    assert n == 1, (n, pattern)


once(
    r'^# Datalog inside SQLite: a handout for new developers\n\n[^\n]*\n',
    """# Datalog inside SQLite: a handout for new developers

[SQLite application](../README.md) · [The IR](../src/vdbe.ts) · [One question at every level](../examples/reach.ts)
""",
)
once(
    r'prints this example at every level described here\. \[This page\]\([^)]*\) shows the same in the browser, for programs of your own too\.',
    'prints this example at every level described here.',
)
once(r' Until it is merged, the code is on the branch `ctk/sqlite-001`\.', '')
once(
    r'\*Diagram: .*?\ncalled by one operation in it\n',
    """```mermaid
flowchart TD
  rules["<b>Rules</b><br/>a question in Datalog<br/>chapters 1 to 3"] -->|"apps/datalog"| plans["<b>Join plans</b><br/>what is joined, in which order<br/>chapter 7"]
  sql["<b>SQL</b><br/>a query<br/>chapter 2"] -->|"SQLite's planner"| own["<b>SQLite's own bytecode</b><br/>what its planner decided<br/>chapters 4 and 9"]
  plans -->|"src/lower.ts"| ir["<b>The vdbe IR</b><br/>loops over cursors, with values and blocks in place of numbers<br/>chapter 6"]
  own -->|"src/lift.ts"| ir
  ir -->|"src/assemble.ts"| bytecode["<b>Bytecode</b><br/>registers and addresses again<br/>chapters 5 and 8"]
  ir -->|"src/compile.ts"| wasm["<b>WebAssembly</b><br/>made while a statement runs<br/>chapters 10 and 11"]
  bytecode -->|"a prepared statement"| sqlite["<b>SQLite</b><br/>reads the tables, runs the statement, hands out the rows<br/>chapter 4"]
  wasm -->|"called by one operation in it"| sqlite
```
""",
)
once(
    r'\*Chart: The interpreter itself takes only a tenth of the time.*?\n\n[^\n]*\n',
    """| Part of SQLite | Share of the running time |
| --- | ---: |
| B-trees: searching, stepping, inserting | 44.9% |
| Comparing rows | 33.5% |
| The interpreter itself | 9.6% |
| Memory | 6.4% |
| Everything else | 5.5% |

*The bytecode for `reach` over the 6,029 calls inside SQLite, 6 seconds, Node 22.24, x86-64.*
""",
)
# the table of files leads to the files
text = re.sub(
    r'(?<=\| )(`(?:src|c|test)/[\w./-]+`(?:, `(?:src|c|test)/[\w./-]+`)*)(?= \|)',
    lambda m: re.sub(r'`([^`]+)`', r'[`\1`](../\1)', m[1]),
    text,
)
text = text.replace('](https://github.com/go-go-golems/compiler-toolkit/blob/main/', '](../../../')
assert 'claude.ai' not in text and '*Chart' not in text and '*Diagram' not in text
open(target, 'w', encoding='utf8').write(text.rstrip('\n') + '\n')
