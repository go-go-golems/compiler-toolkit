"""Verify the reverse patch, exact inputs and installed source entry points."""
import subprocess
from sources import staged, root

fixture = root/'ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-input.lisp'
for version in ['before', 'candidate']:
    with staged(version, 'probe.mjs') as (workspace, facts):
        print('STAGE', facts, flush=True)
        for backend in ['vm', 'native']:
            subprocess.run(['node', '--conditions=ctk-source', '--stack-size=4000', 'probe.mjs',
                            fixture, version, backend], cwd=workspace, check=True)
