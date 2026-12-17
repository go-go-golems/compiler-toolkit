"""Upload one annotated implementation edition. The original remains available."""
from pathlib import Path
import re
from subprocess import run
import sys
from tempfile import TemporaryDirectory

guide, article = map(Path, sys.argv[1:3])
name = sys.argv[3]
assert guide.parent.parent == article.parent.parent
assert guide.parent.parent.name.startswith(name.split()[0] + '--')
directory = '/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance/Implementation'
header = Path('ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex')
with TemporaryDirectory(prefix='cl-reader-') as folder:
    companion = Path(folder)/article.name
    # On a reader the vault is absent. Preserve the visible cross-reference.
    body = re.sub(r'\[\[[^\]\n]+\|([^\]\n]+)\]\]', r'\1', article.read_text())
    assert '[[Projects/' not in body
    companion.write_text(body)
    run(['remarquee','upload','bundle',guide,companion,'--name',name+' - Implementation',
         '--remote-dir',directory,'--latex-header-file',header,'--toc-depth','2',
         '--non-interactive'],check=True)
