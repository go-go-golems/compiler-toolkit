"""Join authored requirements by identity and inventory the observed CL package roles.
Use after fetching the named logs from Gate. This analysis never runs a Lisp form.
"""
from collections import Counter
from pathlib import Path
import csv
import json

out=Path(__file__).resolve().parents[1]/'sources'
def markers(file):
    for line in (out/file).read_text().splitlines():
        if line.startswith('    | '):
            yield line[6:]

absent={
    ('CALL-METHOD','MACRO'):'local-effective-method',
    ('LOOP-FINISH','MACRO'):'local-extended-loop',
    ('PPRINT-POP','MACRO'):'local-logical-block',
    ('PPRINT-EXIT-IF-LIST-EXHAUSTED','MACRO'):'local-logical-block',
    ('CONCATENATED-STREAM-STREAMS','SETTER'):'reference-only-setter',
}
cells={}
for line in markers('14-roles-gate.txt'):
    if not line.startswith('CELL\t'): continue
    _,name,kind,status,observed=line.split('\t')
    key=(name,kind)
    assert key not in cells
    cells[key]=(status,observed)
assert set(k for k,v in cells.items() if v[0]=='absent')==set(absent)
assert len({n for n,k in cells})==978
print('distinct symbols',len({n for n,k in cells}),'roles',len(cells),dict(Counter(s for s,_ in cells.values())))
with (out/'14-roles.tsv').open('w') as f:
    write=csv.writer(f,delimiter='\t',lineterminator='\n').writerow
    write(('name','role','raw_result','observed_cells','disposition'))
    for key,(status,actual) in sorted(cells.items()):
        write((*key,status,actual,absent.get(key,status)))
expected={
    'place-once':['10','0','10'],
    'index-policy':[':BAD','2'],
    'held-closure':['7','6','NIL'],
    'values-after-cleanup':['1','NIL','3','(:INNER)',':OUTER'],
    'live-redefinition':['6','9'],
    'load-extent':['(NIL "OBSERVATION" T)','T','T','T'],
    'init-once':['1','(1)','T','1'],
    'live-restart':['7','8','(SIMPLE-ERROR :UNWIND :RESTART)'],
}
observed={}
for arch in ['x64','arm64']:
    # The Gate script runs the two checking modes sequentially. Within
    # each process the driver runs first the VM, then the native compiler.
    schedule=[(mode,engine) for mode in ['off','on'] for engine in ['vm','native']]
    completed=0
    results={}
    released=False
    for line in markers('13-'+arch+'.txt'):
        tag,_,data=line.partition(' ')
        if tag not in ('OBLIGATIONS','OBSERVE','CLOSURE'): continue
        mode,engine=schedule[completed]
        if tag=='OBSERVE':
            row=json.loads(data)
            name=row['id']
            assert name not in results and row['engine']==engine
            assert row['result']==expected[name]
            assert (row['invocations']>0)==(engine=='native')
            assert (row['entries']>0)==(engine=='native')
            results[name]=(row['entries'],row['invocations'])
        elif tag=='CLOSURE':
            assert not released and data==engine+' released' and 'held-closure' in results
            released=True
        else:
            platform,node,policy,count,ids=data.split()
            assert (platform,policy,int(count))==(arch,engine,len(expected))
            assert list(results)==ids.split(',')==list(expected) and released
            for name,counters in results.items():
                observed[arch,mode,engine,name]=(node,*counters)
            results={}
            released=False
            completed+=1
    assert completed==len(schedule) and not results
print('authored obligations',len(expected),'observations',len(observed))
with (out/'14-obligations.tsv').open('w') as f:
    write=csv.writer(f,delimiter='\t',lineterminator='\n').writerow
    write(('arch','checks','engine','requirement','node','entries','invocations','values'))
    for key,info in observed.items():
        write((*key,*info,json.dumps(expected[key[-1]])))

# Verify that every chapter link in the register exists and each name
# contributes to exactly one cohort. The syntax chapter shares Reader.
import re
matrix=next((out.parent/'reference').glob('91-*.md'))
text=matrix.read_text()
for link in re.findall(r'\]\(([^)]+)\)',text):
    if not link.startswith('https:'): assert (matrix.parent/link).is_file(),link
index=out.parent.parents[1]/'13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv'
with index.open() as f:
    registrations=Counter(row['chapter'] for row in csv.DictReader(f,delimiter='\t'))
registrations['environment']+=1
mapped=re.findall(r'\| `([a-z-]+)` ([0-9]+) \|',text)
assert len(mapped)==len(registrations)
assert {group:int(count) for group,count in mapped}==registrations
print('cohorts',len(registrations),'CTK registrations',sum(registrations.values()))
