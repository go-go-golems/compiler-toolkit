"""Verify a candidate against its own four packed receipts and the SBCL control.

Pass one or more profile names for diagnostic output while the others run.
With no arguments every supported profile is required. The join reports
disagreements, not an edited outcome for any RT program.
"""
import argparse
from collections import Counter
import csv
import gzip
import json
from pathlib import Path
import subprocess
import sys

scripts = Path(__file__).resolve().parent
control = scripts.parent / 'sources'
profiles = ['vm-x64','vm-arm64','native-x64','native-arm64']
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--receipts', nargs=2, metavar=('REQUEST','DIR'),
                    help='Use the named Gate request and write its projections beside its packed logs')
parser.add_argument('profiles', nargs='*')
args = parser.parse_args()
request, directory = args.receipts or ('r8844',control)
out = Path(directory).resolve()
selected = args.profiles or profiles
assert set(selected) <= set(profiles) and len(set(selected)) == len(selected)


def table(file):
    with file.open() as input:
        rows = list(csv.DictReader(input,delimiter='\t'))
    index = {row['name']:row for row in rows}
    assert len(index) == len(rows)
    return index


def actual(diagnostic):
    # Only compare the fixed reports with a single Actual value field.
    # Remove the printer's indentation at line wraps. Preserve internal spaces.
    _, marker, rest = diagnostic.partition('\nActual value:\n')
    assert marker and not rest.count('Actual value:')
    return ' '.join(line.strip() for line in rest.strip().splitlines())


ref = table(control/'71-reference.tsv')
with gzip.open(control/'71-failures.json.gz') as stream:
    reports = json.load(stream)
assert len(ref) == 21829
print('Request',request,'profiles', *selected)
print('SBCL',dict(Counter(row['ordered'] for row in ref.values())))
print('SBCL ordered vs stock status differences',sum(row['ordered']!=row['stock'] for row in ref.values()))
all_rows, all_chapters, all_reports = {}, {}, {}
fixed = {'LOOP.1.40','LOOP.1.41','LOOP.1.42','LOOP.1.43',
         'FORMAT.F.5','FORMAT.F.8','FORMAT.F.45','FORMATTER.F.45','FORMAT.E.6'}
for profile in selected:
    tag = '15-'+profile
    mode,arch = profile.split('-')
    source = out / (tag+'.gate.txt')
    assert source.read_text().splitlines()[0].startswith(request+' cl/rt-'+mode+' @'+arch+' (job ')
    # Require the complete ordered proofs, including transcript and row hashes.
    # Regenerate the projection rather than trusting an edited TSV file.
    subprocess.run([sys.executable,str(scripts/'03-ledger.py'),'--packed','--save',str(out/tag),str(source)],
                   check=True, stdout=subprocess.DEVNULL)
    lines = (out/(tag+'.txt')).read_text().splitlines()
    assert lines[2] == 'REGISTERED 21830 SHARED 21829 BY-CHARACTER 82 EXTRA ["DISASSEMBLE.ERROR.3"]'
    assert lines[3].endswith('DIGEST-COMMON 1e110b2456d8ba908584697170d5a2c5143355fd4a23fe0977963d09360200d3')
    assert lines[4].split()[:3] == ['PROFILE',mode,arch] and lines[4].endswith(' all 21828')
    data = table(out/(tag+'.tsv'))
    assert len(data) == 21830 and set(data)-set(ref)=={'DISASSEMBLE.ERROR.3'}
    chapters = [json.loads(line[len('CHAPTER '):]) for line in lines if line.startswith('CHAPTER ')]
    assert len(chapters)==24 and len({row['chapter'] for row in chapters})==len(chapters)
    failures = json.loads((out/(tag+'.json')).read_text())
    assert set(failures)=={n for n,r in data.items() if r['result']=='fail'}
    for name,r in ref.items():
        assert data[name]['reference']==r['reference'] and data[name]['chapter']==r['chapter']
    assert {n for n,r in data.items() if r['result']=='omitted'}=={'LOAD-PATHNAME.1','LOAD-TRUENAME.1'}
    outcomes = Counter(r['result'] for r in data.values())
    end = chapters[-1]
    print('\n',lines[4],dict(outcomes))
    print('Recorded event counts and per-process peak KiB')
    print('entries',sum(c['entries'] for c in chapters),'invocations',sum(c['invocations'] for c in chapters),
          'cases with entry',sum(r['native_entries'] not in ('0','-') for r in data.values()),
          'cases invoking code',sum(c['entered'] for c in chapters),
          'linked',end['linked'],'released',end['released'],'live bytes',end['liveBytes'],
          'peak KiB',max(c['peakKiB'] for c in chapters))
    if mode=='native':
        passive = [r for r in data.values() if r['native_invocations']=='0']
        print('No native invocation',len(passive),'of which no native entry',
              sum(r['native_entries']=='0' for r in passive))
    print('SBCL and CTK',dict(Counter((r['ordered'],data[n]['result']) for n,r in ref.items())))
    sole = [n for n in failures if n not in reports]
    pairs = sorted(set(failures)&set(reports)&fixed)
    unequal = [n for n in pairs if actual(failures[n])!=actual(reports[n])]
    print('CTK discrepancies absent from SBCL reports',sole)
    print('shared fixed discrepancies',len(pairs),'different printed packets',unequal)
    for n in sorted(failures):
        print(' ',n,actual(failures[n]) if n in fixed or n=='FORMAT.E.26' else 'inspect original report')
    all_rows[profile], all_chapters[profile], all_reports[profile] = data, chapters, failures

baseline = all_rows[selected[0]]
assert all(list(r)==list(baseline) for r in all_rows.values())
def variations(field):
    return [n for n in baseline if len({obs[n][field] for obs in all_rows.values()})!=1]
different = variations('result')
print('\nObserved profile status differences',len(different),different)
same_failures = set.intersection(*(set(f) for f in all_reports.values()))
print('Shared discrepancies with differing reports',sorted(n for n in same_failures
      if len({f[n] for f in all_reports.values()})!=1))
if selected != profiles:
    print('DIAGNOSTIC ONLY. Full four-profile matrix withheld.')
    raise SystemExit()
for field in ['native_entries','native_invocations']:
    changed = [n for n in baseline if all_rows['native-x64'][n][field]!=all_rows['native-arm64'][n][field]]
    print('Cross-ISA differences in '+field,len(changed),changed[:5])
with (out/'15-native-scope.tsv').open('w') as stream:
    writer = csv.writer(stream, delimiter='\t',lineterminator='\n')
    writer.writerow(['name','chapter','x64_entries','arm64_entries','x64_calls','arm64_calls'])
    for n, row in all_rows['native-x64'].items():
        arm = all_rows['native-arm64'][n]
        calls = row['native_invocations'], arm['native_invocations']
        if '0' in calls or calls[0]!=calls[1]:
            writer.writerow([n,row['chapter'],row['native_entries'],arm['native_entries'],*calls])
with (out/'15-chapters.tsv').open('w') as stream:
    keys = list(all_chapters[selected[0]][0])
    writer = csv.writer(stream, delimiter='\t',lineterminator='\n')
    writer.writerow(['profile',*keys])
    for profile,chapters in all_chapters.items():
        for chapter in chapters:
            writer.writerow([profile,*(chapter[k] for k in keys)])
with (out/'15-exceptions.tsv').open('w') as stream:
    writer = csv.writer(stream, delimiter='\t',lineterminator='\n')
    writer.writerow(['name','chapter','SBCL',*profiles])
    for n,r in baseline.items():
        states = [ref[n]['ordered'] if n in ref else 'unregistered']+[all_rows[p][n]['result'] for p in profiles]
        if set(states)!={'pass'}:
            writer.writerow([n,r['chapter'],*states])
