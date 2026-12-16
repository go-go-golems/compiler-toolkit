"""Identify driver, file, host and resource-sensitive forms for human review.
This is an index, never a sandbox or an automatic grant of capabilities.
"""
from pathlib import PurePosixPath
from hashlib import sha256
import io
import re
import sys
import tarfile

archive = open(sys.argv[1], 'rb').read()
assert sha256(archive).hexdigest() == '751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9'
groups = {
    'host': r'\((?:[-a-z.0-9]+::?)?(?:system|run-program|quit|exit|shell|foreign-funcall|setenv|getenv|exec|ed|dribble|room|sleep|break|invoke-debugger)\b',
    'io': r'\((?:open|with-open-file|delete-file|rename-file|ensure-directories-exist|compile-file|load)\s',
    'input': r'\((?:read|read-line|read-char|y-or-n-p|yes-or-no-p|read-byte)\s*\)',
    'work': r'\b(?:array-total-size-limit|array-dimension-limit|call-arguments-limit|char-code-limit|lambda-parameters-limit|most-positive-fixnum)\b|\b[1-9]\d{5,}\b',
}
with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as tar:
    for entry in tar:
        path = PurePosixPath(*PurePosixPath(entry.name).parts[1:])
        if not entry.isfile() or path.suffix != '.lsp':
            continue
        lines = tar.extractfile(entry).read().decode('utf-8', errors='replace').splitlines()
        for i,line in enumerate(lines, 1):
            for risk,regex in groups.items():
                if re.search(regex,line,re.I) and not line.lstrip().startswith(';'):
                    print(risk, path, i, sep='\t')
