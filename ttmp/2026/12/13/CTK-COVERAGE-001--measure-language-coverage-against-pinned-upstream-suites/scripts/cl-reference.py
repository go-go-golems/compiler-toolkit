"""Join the successful cl/coverage log with HyperSpec 7.0 and the source inventory."""
import csv
import json
import re
import sys
from itertools import product
from pathlib import Path

ticket = Path(__file__).resolve().parents[1]
repo = ticket.parents[4]
spec = Path(sys.argv[2]) if len(sys.argv) > 2 else next(ticket.parent.glob('CTK-CL-001--*')) / 'sources/specs/HyperSpec'
index = (spec / 'Data/Map_Sym.txt').read_text().splitlines()
links = dict(zip(index[::2], index[1::2], strict=True))
ledger = next(ticket.parent.glob('CTK-CL-006--*/sources/inventory.tsv'))
with ledger.open() as f:
    expected = {r['name']: r['status'] for r in csv.DictReader(f, delimiter='\t') if r['status'].startswith('verified')}
observations = [json.loads(line[6:]) for line in Path(sys.argv[1]).read_text().splitlines() if line.startswith('HEADS ')]
if not expected or len(observations) != len(expected) or {n: s for n, s, _ in observations} != expected:
    raise ValueError('gate observations differ from the verified rows in CTK-CL-006')

# The source resolver has explicit cases, module declarations and selectors.
# Include operations for which no successful upstream expression supplies a head.
src = repo / 'apps/common-lisp/src'
ops = set(re.findall(r"case '([^']+)'", (src / 'resolve.ts').read_text()))
ops.update(['DEFUN', 'DEFPARAMETER', 'REST'])
ops.update(re.findall(r"'([A-Z]+)'", next(line for line in (src / 'lists.ts').read_text().splitlines()
                                          if line.startswith('const accessors ='))))
for width in range(1, 5):
    ops.update('C' + ''.join(seq) + 'R' for seq in product('AD', repeat=width))

# Text operations live in a separate source resolver. Read the public
# spellings from its unary list, direct dispatches and comparison suffixes.
text = (src / 'text-forms.ts').read_text()
unary = text.split('const unary = [', 1)[1].split('] as const', 1)[0]
ops.update(re.findall(r"'([A-Z-]+)'", unary))
ops.update(re.findall(r"op === '([A-Z-]+)'", text))
relations = text.split('const relations = new Map([', 1)[1].split('] as const', 1)[0]
for suffix in re.findall(r"\['([^']+)',", relations):
    ops.update(('CHAR' + suffix, 'STRING' + suffix))

rows = []
for op in sorted(ops):
    page = (spec / 'Data' / links[op]).resolve()
    if not page.is_file():
        raise FileNotFoundError(page)
    link = '../../' + spec.parents[2].name + '/sources/specs/HyperSpec/' + str(page.relative_to(spec.resolve()))
    columns = [sorted(name for name, s, heads in observations if s == status and op in heads)
               for status in ('verified', 'verified-with-helper')]
    rows.append((op, link, *columns))

out = ticket / 'sources/cl-reference.md'
with out.open('w') as f:
    f.write("""# Common Lisp source forms and their ANSI test IDs

Each link resolves through the local HyperSpec symbol index. See [reference setup](SPECS.md) to restore the distribution. The [per-name inventory](../../CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv) supplies verification status. [The compiler](../../../../../../apps/common-lisp/README.md) defines the supported subset.

This is a **syntactic index** of the bodies that passed the independent comparison. The registration walk collects distinct Common Lisp symbols at the heads of lists, stopping at quoted data. An expression can have many heads. A branch may never execute, and a binding list can resemble a call. The index excludes helper definitions outside the test body. A dash indicates a gap in this selection, even if a local workspace test exercises the operation. These counts cannot be added to estimate language conformance.

The [list fixtures](../../../../../../apps/common-lisp/test/lists.test.ts) exercise composed selectors, ordinal access and module definitions. The [text fixtures](../../../../../../apps/common-lisp/test/text.test.ts) exercise string and character literals, `SYMBOL-NAME`, indexed mutation, case conversion and comparisons. These workspace checks are separate from the upstream totals. The text subset stores Unicode scalars and uses ASCII for classification and case operations.

For text, compare `CHAR`, `STRING/=` and `CHAR/=`. A successful string inequality returns a position. Character inequality checks every pair.

Start with `VALUES` for the result convention, `LET` and `LET*` for binding visibility, then `CATCH`, `THROW` and `UNWIND-PROTECT` for nonlocal exits. Follow each test name to its source file in the inventory. Compare the complete sequence of values, including zero values. A helper-assisted case uses a specialized harness definition and stays in its own column.

""")
    f.write(f'Of {len(rows)} source forms, {sum(bool(a or b) for _, _, a, b in rows)} have a head in the {len(expected)} matched bodies.\n\n')
    f.write('| Form | Verified original | Matched with specialized helper |\n| --- | --- | --- |\n')
    for op, link, direct, assisted in rows:
        def names(items):
            return ', '.join('`' + n + '`' for n in items) or '—'
        f.write(f'| [`{op}`]({link}) | {names(direct)} | {names(assisted)} |\n')
    f.write('\nRun `python3 scripts/cl-reference.py PATH_TO_CL_COVERAGE_JOB_LOG` from this ticket after a successful inventory checkpoint. An optional second argument selects a restored HyperSpec directory.\n')
print(out, len(rows), 'forms,', len(expected), 'observations')
