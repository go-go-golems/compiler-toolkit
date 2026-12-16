"""Join the frozen CL-018 and combined registries by name, verifying both inputs.

From the repository root invoke this with the new Gate request. Retain
the packed 15-<profile>.gate.txt files in this ticket's sources directory.
Diagnostic partial runs name their profiles on the command line.
"""
import argparse
from collections import Counter
import csv
import json
from pathlib import Path
from shutil import copyfile
import subprocess
import sys
from tempfile import TemporaryDirectory

ticket = Path(__file__).resolve().parents[1]
reference = ticket.parents[1]/'15/CTK-CL-018--common-lisp-release-qualification'
profiles = ['vm-x64','vm-arm64','native-x64','native-arm64']


def project(request, folder, output, selection):
    for label in selection:
        name = '15-'+label+'.gate.txt'
        source = folder/name
        with source.open() as stream:
            headline = stream.readline().rstrip()
        assert headline.endswith('its items passed'), headline
        copyfile(source,output/name)
    subprocess.run([sys.executable, str(reference/'scripts/15-matrix.py'),
                    '--receipts',request,str(output),*selection],check=True,stdout=subprocess.DEVNULL)


def indexed(path):
    with path.open() as stream:
        rows = list(csv.DictReader(stream,delimiter='\t'))
    index = {r['name']:r for r in rows}
    assert len(index)==len(rows)
    return index


def compare(a,b,selection):
    consensus = {}
    differences = []
    for label in selection:
        key = '15-'+label
        left,right = a/key,b/key
        # Archive digest, random state, registration summary, raw and common
        # identity digests and host profile must all describe the same input.
        first = left.with_suffix('.txt').read_text().splitlines()[:5]
        last = right.with_suffix('.txt').read_text().splitlines()[:5]
        assert first==last, (label,first,last)
        old,new = (indexed(p.with_suffix('.tsv')) for p in (left,right))
        assert list(old)==list(new)
        was,now = (json.loads(p.with_suffix('.json').read_text()) for p in (left,right))
        counts = Counter()
        for name,r in old.items():
            s = new[name]
            assert (r['chapter'],r['reference'])==(s['chapter'],s['reference'])
            counts[r['result'],s['result']] += 1
            before,after = r['result'],s['result']
            view = (after,now.get(name))
            if consensus.setdefault(name,view)!=view:
                differences.append((label,name,'cross-profile',consensus[name][0],after))
            if before!=after:
                differences.append((label,name,'status',before,after))
            if name in was and name in now and was[name]!=now[name]:
                differences.append((label,name,'failure report changed',before,after))
        print(label,'by identity',dict(counts))
        if label.startswith('native'):
            for field in ['native_entries','native_invocations']:
                by_case = [(name,int(row[field]),int(new[name][field])) for name,row in old.items()
                           if row['result']!='omitted']
                delta = [(after-before,name) for name,before,after in by_case if before!=after]
                print(label,field,'before',sum(x for _,x,_ in by_case),'after',sum(y for _,_,y in by_case),
                      'changed',len(delta),'min/max change',min(delta,default=None),max(delta,default=None))
    return differences


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('request')
    parser.add_argument('profiles',nargs='*')
    parser.add_argument('--directory',type=Path,default=ticket/'sources')
    args = parser.parse_args()
    selected = args.profiles or profiles
    assert len(selected)==len(set(selected)) and set(selected)<=set(profiles)
    with TemporaryDirectory() as baseline, TemporaryDirectory() as candidate:
        old,new = Path(baseline),Path(candidate)
        project('r8844',reference/'sources',old,selected)
        project(args.request,args.directory,new,selected)
        print('CONTROL r8844 CANDIDATE',args.request)
        changed = compare(old,new,selected)
        for entry in changed:
            print('REVIEW',*entry,sep='\t')
        print('IDENTITY OR DIAGNOSTIC CHANGES',len(changed))
        if selected!=profiles:
            print('DIAGNOSTIC ONLY. Full comparison withheld.')
        if changed:
            raise SystemExit('Review the listed status or diagnostic changes against both packed records')


if __name__=='__main__':
    main()
