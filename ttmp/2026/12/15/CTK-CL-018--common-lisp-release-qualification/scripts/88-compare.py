"""Join complete 03-ledger exports by original identity. No retesting or renaming."""
import csv
import json
from pathlib import Path

sources = Path(__file__).resolve().parents[1] / 'sources'
modes = ('vm', 'native')
selections = dict(main='streams,printer', context='files,streams', qualified='files,streams,printer')


def read(selection, mode):
    stem = sources / f'88-{selection}-{mode}'
    metadata = stem.with_suffix('.txt').read_text().splitlines()
    profile, = [line.split() for line in metadata if line.startswith('PROFILE ')]
    _, engine, arch, version, chapters, count = profile
    assert (engine, chapters) == (mode, selections[selection])
    with stem.with_suffix('.tsv').open() as table:
        rows = list(csv.DictReader(table, delimiter='\t'))
    records = {row['name']: row for row in rows}
    assert len(records) == len(rows) == int(count)
    assert all(row['result'] in ('pass', 'fail') for row in rows)
    assert all(int(row['native_entries']) >= 0 if mode == 'native'
               else row['native_entries'] == '0' for row in rows)
    assert list(dict.fromkeys(row['chapter'] for row in records.values())) == chapters.split(',')
    failed = json.loads(stem.with_suffix('.json').read_text())
    assert list(failed) == [name for name, row in records.items() if row['result'] == 'fail']
    tree, = [line.split()[1] for line in metadata if line.startswith('TREE ')]
    return records, (arch, version, tree)


def differences(before, after):
    # An overlapping chapter must supply the same ordered names and dispositions.
    columns = ('name', 'chapter', 'reference')
    overlap = before.keys() & after.keys()

    def shared(rows):
        return [tuple(r[c] for c in columns) for name, r in rows.items() if name in overlap]

    assert overlap and shared(before) == shared(after)
    return {name: [row['result'], after[name]['result']] for name, row in before.items()
            if name in overlap and row['result'] != after[name]['result']}


def reference(tree):
    outcomes, started = {}, []
    lines = (sources / '88-oracle-log.txt').read_text().splitlines()
    assert 'ARCHIVE ' + tree in lines
    for line in lines:
        if line.startswith('REFERENCE-START '):
            started.append(line.split()[1])
        if line.startswith('REFERENCE '):
            _, name, verdict = line.split()
            outcomes[name] = verdict
    assert started and started == list(outcomes)
    assert all(verdict in ('pass', 'fail') for verdict in outcomes.values())
    assert f"REFERENCE-END {list(outcomes.values()).count('pass')} {len(started)}" in lines
    return outcomes


def decimal(mode, tree, full):
    lines = (sources / f'87-decimal-{mode}.txt').read_text().splitlines()
    assert any(line.startswith('TREE ' + tree + ' ') for line in lines)
    observations = [json.loads(line.partition(' ')[2]) for line in lines if line.startswith('OBSERVE ')]
    names = [name for name in full if name.startswith(('FORMAT.F.', 'FORMAT.E.', 'FORMATTER.F.', 'FORMATTER.E.'))]
    assert [name for name, _, _ in observations] == names
    passed = sum(match for _, match, _ in observations)
    entered = len(names) if mode == 'native' else 0
    assert f'DECIMAL decimal-{mode} {len(names)} {passed} {entered}' in lines
    changes = [name for name, match, _ in observations if match != (full[name]['result'] == 'pass')]
    return dict(cases=len(names), passed=passed, entered=entered, status_changes=changes)


def fields():
    def read_fields(label):
        samples = {}
        for line in (sources / f'87-{label}-log.txt').read_text().splitlines():
            if line in ('CTK', 'SBCL'):
                current = samples[line] = {}
            if line.startswith('FIELD '):
                key, result = line[6:].rsplit(' "', 1)
                assert key not in current
                current[key] = json.loads('"' + result)
        assert list(samples['CTK']) == list(samples['SBCL'])
        return samples

    before, after = read_fields('scale'), read_fields('rounded')
    assert list(before['CTK']) == list(after['CTK'])
    return {platform: dict(cases=len(old), changed=[key for key in old if old[key] != after[platform][key]])
            for platform, old in before.items()}


def compare():
    report, qualified = {}, {}
    profiles = set()
    for mode in modes:
        groups = [read(label, mode) for label in selections]
        profiles.update(profile for _, profile in groups)
        main, control, full = (rows for rows, _ in groups)
        assert list(dict.fromkeys([*control, *main])) == list(full)
        qualified[mode] = full
        by_chapter = {}
        for row in full.values():
            chapter = by_chapter.setdefault(row['chapter'], dict(cases=0, passed=0, entered=0))
            chapter['cases'] += 1
            chapter['passed'] += row['result'] == 'pass'
            chapter['entered'] += int(row['native_entries']) > 0
        report[mode] = dict(chapters=by_chapter, main_to_qualified=differences(main, full),
                            context_to_qualified=differences(control, full),
                            archive_disagreements=[name for name, row in full.items() if row['result'] == 'fail'])
    profile, = profiles
    report['profile'] = profile
    assert list(qualified['vm']) == list(qualified['native'])
    report['vm_to_native'] = differences(qualified['vm'], qualified['native'])
    report['native_without_invocation'] = [
        name for name, row in qualified['native'].items() if row['native_entries'] == '0'
    ]
    report['decimal_after_carry'] = {mode: decimal(mode, profile[2], qualified[mode]) for mode in modes}
    report['carry_fields'] = fields()
    report['reference_columns'] = ['sbcl', *modes]
    report['reference'] = {name: [status, *(qualified[mode][name]['result'] for mode in modes)]
                           for name, status in reference(profile[2]).items()}
    return report


print(json.dumps(compare(), indent=2))
