"""Replay the workload oracles and bind each original table to its Gate receipt.

From the checkout root, python3 -B path/to/13-audit.py > path/to/sources/13-timings.tsv
The optional arguments select studies. A row describes one timing request. A
JSON line may be one phase or one process depending on the named auditor.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
from subprocess import check_output
import sys

day = Path(__file__).resolve().parents[2]
source = Path(__file__).resolve().parent.parent / 'sources'
auditors = {
    'system': 'CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py',
    'helpers': 'CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/04-summary.py',
    'events': 'CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py audit',
    'groups': 'CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/05-summary.py',
    'calls': 'CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/08-summary.py',
    'products': 'CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/03-summary.py',
    'revisions': 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/22-revisions.py audit',
    'revisions-repeat': 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/22-revisions.py audit',
    'boundary': 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/25-summary.py',
    'service': 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/51-summary.py',
    'service-heap': 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-summary.py',
    'service-prime': 'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/53-summary.py',
}
service = {'service':'50','service-heap':'52','service-prime':'53'}


def audit(study):
    program, *args = auditors[study].split()
    label = 'clperf07-' + study
    records = source / (label + '.jsonl')
    if study in service:
        prefix = service[study] + '-'
        launch = source / (prefix + 'time.txt')
        table = source / (prefix + 'workers.tsv')
        for kind in (['ranges'] if study == 'service' else ['ranges','events']):
            derived = check_output([sys.executable,'-B',day / program,records,'--'+kind])
            assert derived == (source / (prefix + kind + '.tsv')).read_bytes(), (label,kind)
    else:
        launch, table = records.with_suffix('.log'), records.with_suffix('.tsv')
    return receipt(records, launch, program, args, table)


def receipt(records, launch, program, args, table):
    """Check one scheduled measurement against its original independent reader."""
    label = records.stem
    result = check_output([sys.executable, '-B', day / program, *args, records])
    assert result == table.read_bytes(), label
    content = records.read_bytes()
    rows = [json.loads(line) for line in content.splitlines()]
    commit, = {r.get('commit', r.get('revision')) for r in rows if r.get('label')}
    assert {r['label'] for r in rows if 'label' in r} == {label}
    status = records.with_suffix('.receipt.txt').read_text()
    (snapshot, request), = re.findall(
        r'^PASS .* timing timing/' + re.escape(label) + r' on ([a-f0-9]+) \((r\d+)\)', status, re.M)
    config, = re.findall(r'submitted with, config ([a-f0-9]+)', status)
    server, = re.findall(r'gate code ([a-f0-9]+) ', status)
    log = launch.read_text()
    assert 'submitted ' + request + ': timing timing/' + label + ':' in log
    head = commit.rstrip('+')
    pending = commit.endswith('+')
    assert 'on tree ' + snapshot + ' (HEAD ' + head + (' + changes)' if pending else ')') in log
    assert 'from HEAD ' + head + (' (+changes)' if pending else ' on ') in status
    assert re.search(r'^  required +bench/timed +x64$', log, re.M)
    assert 'uu: ' in log and '1 items run' in status
    state = records.with_suffix('.state.txt').read_text()
    cpu, = re.findall(r'^before: .*; cpu (\d+) at ', state, re.M)
    seconds, = re.findall(r'^after: .*; (\d+) s; exit 0$', state, re.M)
    return [label, request, snapshot, commit, config, server, 'uu', 'x64', cpu, seconds, len(rows),
            sha256(content).hexdigest(), sha256(result).hexdigest(), program]


if __name__ == '__main__':
    rows = [audit(name) for name in (sys.argv[1:] or auditors)]
    assert len({row[1] for row in rows}) == len(rows)
    print('label request snapshot head config gate host arch cpu timed_seconds records jsonl_sha256 tsv_sha256 auditor'.replace(' ', '\t'))
    for row in rows:
        print(*row, sep='\t')
