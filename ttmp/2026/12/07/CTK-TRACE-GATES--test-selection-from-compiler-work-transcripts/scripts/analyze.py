"""Build a local evidence dataset from an index or one or more Claude Code JSONLs."""
import argparse
import hashlib
import glob
import json
import re
import subprocess
import tempfile
from pathlib import Path
from datetime import datetime
from collections import defaultdict

HERE = Path(__file__).resolve().parent
PREFIX = r'(?:^|&&|;|\n|\|\|)\s*(?:(?:[A-Za-z_]\w*=\S+|time|timeout\s+\d+)\s+)*'
RUNNERS = {
    'gate': r'npm\s+run\s+gate\b|node\s+[^;&|\n]*?tools/gate/gate\.ts\b',
    'workspace tests': r'npm\s+(?:(?:--workspace|-w|--prefix)\s+\S+\s+)?(?:test\b|run\s+test(?:\b|:))',
    'node tests': r'node\s+[^;&|\n]*?(?:--test\b|\S+\.test\.ts\b)',
    'real-world': r'(?:node|bash)\s+[^;&|\n]*?realworld\.(?:ts|sh)\b',
    'corpus': r'(?:node|bash)\s+[^;&|\n]*?(?:csmith|gcc-torture)[\w./-]*\.(?:sh|ts)\b',
    'benchmark': r'(?:node|bash)\s+[^;&|\n]*?(?:bench\.ts|tools/bench/[\w.-]+\.sh)\b',
    'type check': r'(?:npx\s+tsc|npm\s+run\s+typecheck)\b',
}
PATTERNS = [(k, re.compile(PREFIX + '(?:' + v + ')')) for k, v in RUNNERS.items()]


def classify(row):
    cmd = (row['command'] or '').strip()
    if row['tool'] != 'Bash':
        if re.search(r'\.(?:[cm]?[jt]sx?|[ch]|go|py|sh|wat|s|cpp|rs)$', row['path'] or '', re.I):
            return 'source edit', 'edit call'
        return
    # Conservative shell subset. Never classify text in a heredoc or a multi-line quoted script.
    if '<<' in cmd or re.search(r"""['"][^'"\n]*\n""", cmd):
        return
    # Mask quoted arguments so a commit message containing "&& npm test" cannot become a run.
    cmd = re.sub(r"""'(?:[^']*)'|"(?:\\.|[^"\\])*" """.rstrip(), ' ARG ', cmd)
    for family, pattern in PATTERNS:
        match = pattern.search(cmd)
        if not match:
            continue
        invocation = re.split(r'[;&|\n]', cmd[match.end():])[0]
        if '--dry-run' in invocation or '--help' in invocation:
            return
        if family == 'gate':
            tier = re.search(r'\b(affected|full|quick)\b', invocation)
            family += ' / ' + (tier[1] if tier else 'default or unspecified')
        tail = row['tail'] or ''
        if row['background'] or 'running in background' in tail.lower():
            status = 'background launch'
        elif re.search(r'(?m)^\s*(?:ℹ |# )?fail\s+[1-9]\d*\b|^not ok \d|AssertionError \[ERR_ASSERTION\]', tail):
            status = 'failure evidence'
        elif re.search(r'(?m)^\s*(?:ℹ |# )?fail\s+0\s*$', tail):
            status = 'zero-failure summary'
        elif row['success'] is None:
            status = 'unknown'
        else:
            status = 'shell OK' if row['success'] else 'shell error'
        return family, status


GATE_LINE = re.compile(r'^\[\s*(?:(\d+) min\s*)?(?:(\d+) s)?\]\s+(uu|bling|laptop)\s+(pass|fail)\s+([\w./-]+):', re.M)


SUMMARY = re.compile(r'^gate (quick|affected|full): (PASS|FAIL): (\d+) jobs [^\n;]+; (?:(\d+) min )?(\d+) s; tree ([a-f0-9]+)\b', re.M)


def target(row):
    text = row['command'] or row['path'] or ''
    # Only export workspace names, test filenames and gate tiers, never whole shell arguments.
    names = re.findall(r'(?<![\w-])(?:apps|packages)/[a-z][a-z0-9-]*|[\w-]+\.test\.(?:ts|js)\b', text)
    return ', '.join(dict.fromkeys(names))


def sources(inputs):
    seen = {}
    for p in inputs:
        if p.suffix == '.md':
            entries = [(Path(m[1]).expanduser(), line.split('|')[4].strip())
                       for line in p.read_text().splitlines()
                       if (m := re.search(r'`([^`]+\.jsonl)`', line)) and line.startswith('|')]
        else:
            entries = [(p.expanduser(), p.stem)]
        for path, task in entries:
            with path.open('rb') as src:
                digest = hashlib.file_digest(src, 'sha256').hexdigest()
            if digest not in seen:
                seen[digest] = (path.resolve(), task)
    return list(seen.values())


def millis(stamp):
    return round(datetime.fromisoformat(stamp).timestamp() * 1000)


def test_only_shell(command):
    """Recognize a foreground test plus optional directory setup, redirects and log filters."""
    masked = re.sub(r"""'(?:[^']*)'|"(?:\\.|[^"\\])*" """.rstrip(), ' ARG ', command)
    masked = re.sub(r'\d*>&\d+', '', masked)
    if '&' in masked.replace('&&', '') or any(t in masked for t in ('$(', '`', '<<')):
        return False
    parts = [p.strip() for p in re.split(r'&&|\|\||[;|\n]', masked) if p.strip()]
    return all(any(pattern.match(part) for _, pattern in PATTERNS)
               or re.match(r'^(?:cd|tail|head|grep|rg|tee|echo)\s', part) for part in parts)


def completion_times(doc):
    """Join terminal Claude background-command notifications by tool-use ID."""
    times = {}
    for turn in doc['turns']:
        message = turn.get('content') or ''
        if turn['role'] != 'user' or not isinstance(message, str) or not turn.get('timestamp'):
            continue
        if not message.startswith(('[SYSTEM NOTIFICATION', '<task-notification>')):
            continue
        for notice in re.findall(r'<task-notification>(.*?)</task-notification>', message, re.S):
            match = re.search(r'<tool-use-id>([\w-]+)</tool-use-id>', notice)
            if match and re.search(r'<status>(?:completed|failed|killed|stopped)</status>', notice):
                call_id = match[1]
                at = millis(turn['timestamp'])
                times[call_id] = min(at, times.get(call_id, at))
    return times


def read_receipts(patterns):
    records = defaultdict(dict)
    for pattern in patterns:
        for path in glob.glob(pattern):
            run = json.loads(Path(path).read_bytes())
            if run.get('schema') == 'ctk-gate-run/1' and run['tree']['hash']:
                key = (run['tier'], run['verdict'].upper(), run['tree']['hash'][:12])
                records[key][run['id']] = run
    return records


def command_interval(row, label, completions):
    if not label or row['tool'] != 'Bash' or not row['at']:
        return None
    start = millis(row['at'])
    if row['id'] in completions:
        end, basis = completions[row['id']], 'background notification'
    elif label[1] == 'background launch' or row['ms'] is None:
        return None
    elif test_only_shell(row['command']):
        end, basis = start + row['ms'], 'foreground command'
    else:
        # A mixed wrapper may spend most of its time building, polling or editing.
        return None
    return dict(start=start, end=end, basis=basis) if end >= start else None


def analyze(inputs, out, archives=None, receipt_globs=()):
    receipts = read_receipts(receipt_globs)
    entries = sources(inputs)
    tasks = {p: task for p, task in entries}
    with tempfile.TemporaryDirectory() as temp:
        if archives is None:
            archives = Path(temp) / 'archive'
            listing = Path(temp) / 'sources'
            listing.write_text('\n'.join(str(p) for p in tasks))
            subprocess.run(['go-minitrace', 'convert', 'claude-code', '--source-list', listing,
                            '--no-subagents', '--output-dir', archives], check=True, stdout=subprocess.DEVNULL)
        sessions = []
        seen_calls = set()
        seen_summaries = set()
        for archive in sorted(archives.glob('active/*/*.minitrace.json')):
            doc = json.loads(archive.read_bytes())
            path = Path(doc['provenance']['source_path']).expanduser().resolve()
            if path not in tasks:
                continue
            session = dict(id=doc['id'], task=tasks[path], calls=[], suites=[], summaries=[])
            timing = doc['timing']
            start = millis(timing['started_at'])
            session['span'] = [start, start + round(timing['duration_seconds'] * 1000)]
            completions = completion_times(doc)
            rows = subprocess.check_output(['go-minitrace', 'query', 'run', '--archive-glob', archive,
                '--cache-mode', 'memory', '--sql-file', HERE / 'calls.sql', '--strict-evidence',
                '--max-rows', '100000', '--max-cell-bytes', '10000000', '--output', 'json'])
            seen_lines = set()
            for row in json.loads(rows):
                label = classify(row)
                if row['id'] in seen_calls:
                    continue
                seen_calls.add(row['id'])
                for m in SUMMARY.finditer(row['tail'] or ''):
                    if m.group() in seen_summaries:
                        continue
                    seen_summaries.add(m.group())
                    tier, verdict, jobs, minute, second, tree = m.groups()
                    summary = dict(tier=tier, verdict=verdict, jobs=int(jobs), tree=tree,
                                   seconds=60*int(minute or 0)+int(second), id=row['id'])
                    # The printed clock has second resolution. Require the same tree, tier,
                    # verdict, job count and a duration rounded to the same second as tools/gate/report.ts.
                    candidates = [r for r in receipts[tier, verdict, tree].values()
                                  if len(r['jobs']) == int(jobs) and (r['ms']+500)//1000 == summary['seconds']]
                    if len(candidates) == 1:
                        run = candidates[0]
                        summary['receipt'] = dict(id=run['id'], start=millis(run['started']),
                                                  end=millis(run['finished']))
                    session['summaries'].append(summary)
                for m in GATE_LINE.finditer(row['tail'] or ''):
                    minute, second, host, outcome, suite = m.groups()
                    key = m.groups()
                    if key not in seen_lines:
                        session['suites'].append(dict(host=host, result=outcome, suite=suite,
                            seconds=60*int(minute or 0)+int(second or 0), id=row['id']))
                        seen_lines.add(key)
                if label:
                    session['calls'].append({**{k: row[k] for k in ('id','at','turn','ms')},
                                             'interval': command_interval(row, label, completions),
                                             'target': target(row), 'family': label[0], 'result': label[1]})
            sessions.append(session)
        if len(sessions) != len(tasks):
            raise ValueError(f'Expected {len(tasks)} sessions, found {len(sessions)}')
        out.write_text(json.dumps(sessions, separators=(',', ':')))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', nargs='+', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--archives', type=Path, help='reuse a matching converted archive directory')
    parser.add_argument('--gate-receipts', action='append', default=[], metavar='GLOB',
                        help='match local ctk-gate-run/1 records to reported gate summaries')
    args = parser.parse_args()
    analyze(args.inputs, args.out, args.archives, args.gate_receipts)
