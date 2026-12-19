"""Check the producer and assert the original and edited reports independently."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import runpy
import subprocess
import sys

here = Path(__file__).resolve().parent
producer = here.parents[1]/'CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.mjs'
events = runpy.run_path(str(producer.with_suffix('.py')))


def execute(pinned):
    with TemporaryDirectory(prefix='ctk-gc-study-') as tmp:
        root = Path(tmp)
        events['prepare'](root, pinned)
        build = events['observe'](root, 'build', -1, 0, 'check', 'gc-age', 'working-tree', producer)
        events['verify_row'](build)
        print('INPUT', json.dumps({k: build[k] for k in ('source', 'image', 'version', 'inputs')}), flush=True)
        answers = [events['report'](index) for index in (1, 2)]
        result = subprocess.run(['node', '--conditions=ctk-source', '--stack-size=4000',
                                 str(here/'03-service.mjs'), *answers], cwd=root, text=True,
                                stdout=subprocess.PIPE)
        print(result.stdout, end='', flush=True)
        result.check_returncode()
        lines = result.stdout.splitlines()
        summary, = [json.loads(s[7:]) for s in lines if s.startswith('RESULT ')]
        assert summary['compiled'] == events['changes']
        assert [summary[k] for k in ('before', 'after')] == answers
        assert sum(s.startswith('CYCLE ') for s in lines) == summary['cycles']
        print('VERIFIED', summary['verified'], 'reports and content-based edit')


if __name__ == '__main__':
    execute(Path(sys.argv[1]))
