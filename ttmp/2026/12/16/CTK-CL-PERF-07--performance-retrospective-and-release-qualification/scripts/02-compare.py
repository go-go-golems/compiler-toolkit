"""Verify the ordered candidate and optional page-stack run by test identity."""
import argparse
import csv
import json
from pathlib import Path
import re
import runpy
from shutil import copyfile
from tempfile import TemporaryDirectory

ticket = Path(__file__).resolve().parents[1]
join = runpy.run_path(str(ticket.parent / 'CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py'))
profiles = join['profiles']
native = [name for name in profiles if name.startswith('native-')]
controls = {
    'r8844': join['reference'] / 'sources',
    'r10231': ticket.parent / 'CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231',
}


def coverage(stem, stack):
    """Read already verified projections. Return all measured cases, including zeros."""
    rows = join['indexed'](stem.with_suffix('.tsv'))
    chapters = [json.loads(line[8:]) for line in stem.with_suffix('.txt').read_text().splitlines()
                if line.startswith('CHAPTER ')]
    if stem.name.startswith('15-native'):
        assert any(c['entries'] and c['invocations'] for c in chapters), 'No native execution'
    samples = {}
    peak = 0
    for c in chapters:
        assert ('samples' in c) == stack, (stem.name, c['chapter'], 'unexpected stack profile')
        if not stack:
            continue
        names = [n for n, r in rows.items() if r['chapter'] == c['chapter'] and r['result'] != 'omitted']
        assert [s[0] for s in c['samples']] == names, (stem.name, c['chapter'], 'missing or reordered samples')
        for name, words, runs, calls, published, full, high in c['samples']:
            assert words == 8192, (name, words)
            fields = (runs, calls, published, full, high)
            assert all(type(v) is int and v >= 0 for v in fields), (name, fields)
            assert full <= runs <= int(rows[name]['native_invocations']) and peak <= high, (name, fields)
            assert runs or (not calls and not published and high == peak), (name, fields)
            peak = high
            samples[name] = (c['chapter'], *fields)
    return samples


def project(request, raw, out, labels, stack=False):
    for label in labels:
        mode, arch = label.split('-')
        host = {'x64': 'uu', 'arm64': 'bling'}[arch]
        with (raw / f'15-{label}.gate.txt').open() as log:
            line = log.readline().strip()
        assert re.fullmatch(re.escape(f'{request} cl/rt-{mode} @{arch}') +
                            rf' \(job j[0-9]+ on {host}\): its items passed', line), line
    out.mkdir()
    join['project'](request, raw, out, labels)
    return {label: coverage(out / ('15-' + label), stack) for label in labels}


def stack_report(output, samples):
    with output.open('w') as stream:
        writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
        writer.writerow(['profile', 'name', 'chapter', 'runs', 'calls', 'published', 'full', 'peak_so_far'])
        for label, cases in samples.items():
            for name, values in cases.items():
                writer.writerow([label, name, *values])
            print(label, 'measured', len(cases))
            for index, field in enumerate(('runs', 'calls', 'published', 'full'), 1):
                values = [case[index] for case in cases.values()]
                print(label, field, 'total', sum(values), 'cases', sum(x > 0 for x in values))
            print(label, 'peak', max(v[-1] for v in cases.values()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('request')
    parser.add_argument('--stack', help='Separate request with both instrumented native profiles')
    parser.add_argument('--root', type=Path, default=ticket / 'sources')
    args = parser.parse_args()
    requests = [args.request] + ([args.stack] if args.stack else [])
    assert len(set(requests)) == len(requests)
    assert all(re.fullmatch('r[0-9]+', r) and r not in controls for r in requests)
    raw = args.root / args.request
    with TemporaryDirectory() as temp:
        folder = Path(temp)
        for request, location in controls.items():
            project(request, location, folder / request, profiles)
        project(args.request, raw, folder / args.request, profiles)
        # Preserve exception names and failure payloads even if the join finds a difference.
        for name in ['15-exceptions.tsv', '15-native-scope.tsv', '15-chapters.tsv']:
            copyfile(folder / args.request / name, raw / name)
        if args.stack:
            stack = args.root / args.stack
            samples = project(args.stack, stack, folder / args.stack, native, True)
            stack_report(stack / 'stack.tsv', samples)
        for request in requests:
            for report in (folder / request).glob('15-*.json'):
                copyfile(report, args.root / request / report.name)
        changes = 0
        compared = []
        for after in ['r10231', *requests]:
            labels = native if after == args.stack else profiles
            for before in ['r8844', *compared]:
                print('CONTROL', before, 'CANDIDATE', after)
                diff = join['compare'](folder / before, folder / after, labels)
                for entry in diff:
                    print('REVIEW', *entry, sep='\t')
                changes += len(diff)
            compared.append(after)
        print('IDENTITY OR DIAGNOSTIC CHANGES ACROSS JOINS', changes)
        if changes:
            raise SystemExit('Inspect changed rows in the packed logs and failure reports')


if __name__ == '__main__':
    main()
