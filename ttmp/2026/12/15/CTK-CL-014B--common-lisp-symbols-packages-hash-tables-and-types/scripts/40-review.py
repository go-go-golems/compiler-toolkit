"""Build the audited disposition ledger from a registration-only Gate log.

Do not run new source through this selection merely because it parses. The
runner pins both the archive and this ordered ledger before passing names
to SBCL. Inspect proposed changes to identities and facilities first.
"""
from collections import Counter
from pathlib import Path
import json
import sys

def disposition(name, origin, helpers, tags, expr):
    if origin != 'original':
        return origin
    if 'LOOP' in tags:
        return 'loop'
    if set(helpers) & {'CHECK-TYPE-ERROR', 'CHECK-PREDICATE', 'CHECK-TYPE-PREDICATE'} or '*SYMBOLS*' in expr:
        return 'universe'
    if name.startswith('TAC-3.') or set(tags) & {'FIND-CLASS', 'CLASS-OF', 'MAKE-INSTANCE', 'CLASS-NAME', 'DEFGENERIC', 'DEFCLASS'} or \
            'CLASSES-ARE-DISJOINT' in helpers or 'MAKE-TYPE-OF.EXAMPLE-STRUCT' in helpers or \
            name in {'TYPE-AND-CLASS-FNS', 'STANDARD-GENERIC-FUNCTION.1', 'STANDARD-GENERIC-FUNCTION.2'}:
        return 'classes'
    if any(h.startswith(('WITH-PACKAGE-ITERATOR-', 'TYPES.')) for h in helpers):
        return 'iteration-helper'
    if name == 'SXHASH.20':
        return 'pathnames'
    if name == 'TYPEP.19':
        return 'random-loop-helper'
    return 'execute'

if __name__ == '__main__':
    rows = {}
    for line in Path(sys.argv[1]).read_text().splitlines():
        if not line.startswith('CATALOG\t'):
            continue
        _, name, chapter, origin, source, helpers, tags, printed, raw, prior = line.split('\t')
        assert name not in rows
        status = disposition(name, origin, helpers.split(','), tags.split(), json.loads(printed))
        assert prior == 'new' or status == 'execute', name
        if status == 'execute':
            assert json.loads(raw) and not set(tags.split()) & {
                'OPEN', 'LOAD', 'COMPILE-FILE', 'DELETE-FILE', 'RENAME-FILE', 'PROBE-FILE',
                'WITH-OPEN-FILE', 'READ', 'READ-LINE', 'READ-FROM-STRING', 'RANDOM'
            }, name
        rows[name] = status
    assert len(rows) == 2429
    print(Counter(rows.values()))
    Path(__file__).with_name('40-reviewed.tsv').write_text(
        'name\tdisposition\n' + ''.join(f'{k}\t{v}\n' for k, v in rows.items()))
