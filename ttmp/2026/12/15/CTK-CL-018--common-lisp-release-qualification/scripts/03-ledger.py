"""Independently rejoin raw RT markers and completed rows against the pinned inventory."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

ticket = Path(__file__).resolve().parents[1]
history = ticket.parents[1] / '13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
parser = argparse.ArgumentParser()
parser.add_argument('log',type=Path)
parser.add_argument('--partial',action='store_true',help='Diagnose a live or interrupted log without claiming completion')
parser.add_argument('--save',metavar='LABEL',help='Save compact evidence under this ticket')
args = parser.parse_args()

with history.open() as source:
    rows = {r['name']:r for r in csv.DictReader(source,delimiter='\t')}
assert len(rows)==21829
assert hashlib.sha256('\n'.join(rows).encode()).hexdigest()=='1e110b2456d8ba908584697170d5a2c5143355fd4a23fe0977963d09360200d3'
# This source arm is disabled on SBCL. Insert its name using the adjacent
# case in the original load order, never an offset from a live result.
extra = 'DISASSEMBLE.ERROR.3'
names = list(rows)
names.insert(names.index('DISASSEMBLE.ERROR.2')+1,extra)
rows[extra]={'state':'ctk-only','chapter':'environment','file':'environment/disassemble.lsp'}
digest = hashlib.sha256()
results,failures,chapters,metadata = {},{},[],[]
active=expected=end=None
selected=[]
with args.log.open() as log:
    for line in log:
        if not line.endswith('\n') and args.partial: break
        token,_,payload = line[:-1].partition(' ')
        if token in ['TREE','REGISTERED','DIGEST-RAW','PROFILE','CHAPTER','ESCAPE','END']:
            metadata.append(line)
        if token=='PROFILE':
            assert expected is None
            engine,arch,version,selection,count = payload.split()
            selected = [n for n in names if selection=='all' or rows[n]['chapter'] in selection.split(',')]
            expected = [n for n in selected if rows[n]['state']!='omitted-by-doit']
            assert len(expected)==int(count)
        if token=='START':
            assert active is None and payload==expected[len(results)],(active,payload,expected[len(results)])
            active=payload
        if token=='RESULT':
            name,status,calls,disposition,*details = json.loads(payload)
            assert name==active and name not in results
            assert disposition==rows[name]['state']
            assert status in ('pass','fail') and len(details)==int(status=='fail')
            assert isinstance(calls,int) and calls>=0
            if engine=='vm': assert calls==0
            if details: failures[name] = details[0]
            results[name]=(status,calls)
            digest.update((payload+'\n').encode())
            active=None
        if token=='CHAPTER':
            record=json.loads(payload)
            chapter=record['chapter']
            current=[n for n in expected if rows[n]['chapter']==chapter]
            assert active is None and len(current)==record['number']
            assert sum(results[n][0]=='pass' for n in current)==record['passed']
            assert sum(results[n][1]>0 for n in current)==record['entered']
            assert sum(results[n][1] for n in current)==record['invocations']
            chapters.append(chapter)
        if token=='END':
            assert end is None
            end=payload.split()
assert expected is not None
if not args.partial:
    assert list(results)==expected and active is None
    assert list(dict.fromkeys(rows[n]['chapter'] for n in expected))==chapters
    assert end==[str(len(results)-len(failures)),str(len(results)),digest.hexdigest()],end
print(engine,arch,version,selection,'expected',len(expected),'completed',len(results),
      'matched',len(results)-len(failures),'failed',len(failures),
      'entered',sum(c>0 for _,c in results.values()),'current',active)
if args.save:
    stem=ticket/'sources'/args.save
    if args.partial:
        # A partial prefix can identify failures, never close a denominator.
        # Do not write a case table or the filenames used by complete runs.
        prefix = f'INCOMPLETE expected={len(expected)} completed={len(results)} next={active} sha256={digest.hexdigest()}\n'
        stem.with_suffix('.incomplete.txt').write_text(prefix+''.join(metadata))
        stem.with_suffix('.incomplete.json').write_text(json.dumps(failures,ensure_ascii=False,indent=2)+'\n')
        raise SystemExit(0)
    stem.with_suffix('.txt').write_text(''.join(metadata))
    with stem.with_suffix('.tsv').open('w') as f:
        writer=csv.writer(f,delimiter='\t',lineterminator='\n')
        writer.writerow(('name','chapter','reference','result','native_entries'))
        for n in selected:
            writer.writerow((n,rows[n]['chapter'],rows[n]['state'],*results.get(n,('omitted','-'))))
    stem.with_suffix('.json').write_text(json.dumps(failures,ensure_ascii=False,indent=2)+'\n')
