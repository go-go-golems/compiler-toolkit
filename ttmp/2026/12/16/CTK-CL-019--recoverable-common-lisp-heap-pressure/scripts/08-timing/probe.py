"""Verify the reverse patch, exact inputs and installed source entry points."""
import subprocess
import sys
from sources import staged, verified_inputs

fixture, _ = verified_inputs(sys.argv[1])
for version in ['before', 'candidate']:
    with staged(version, 'probe.mjs') as (workspace, facts):
        print('STAGE', facts, flush=True)
        for backend in ['vm', 'native']:
            subprocess.run(['node', '--conditions=ctk-source', '--stack-size=4000', 'probe.mjs',
                            fixture, version, backend], cwd=workspace, check=True)
