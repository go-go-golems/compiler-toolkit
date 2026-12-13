"""Read the saved 048 receipts. Optionally extract the relevant training slots after preparation."""
import csv
import json
from pathlib import Path

s = Path(__file__).resolve().parent
out = s.parent / 'sources'
old = json.loads(next(s.parents[1].glob('CTK-JS-049--*/sources/count.json')).read_text())
proof = json.loads((out / 'proof.json').read_text())
assert old['stdout'] == proof['output'] and old['selected'] == proof['selections']

def rows(name):
    with (out / (name + '.tsv')).open() as f:
        return list(csv.DictReader(f, delimiter='\t'))

sites = rows('sites')
def cost(site, target):
    matches = [r for r in sites if r['site'] == site and r['target'] == target]
    return tuple(sum(int(r[k]) for r in matches) for k in ('calls', 'inclusive_Ir'))

for key, a in old['calls'].items():
    calls, ir = cost(*key.split())
    if a['inclusiveIr'] != ir or a['calls'] != calls:
        print(key, a['calls'], calls, a['inclusiveIr'], ir, ir - a['inclusiveIr'])
total = proof['total_Ir']
print('whole program', old['instructions'], total, total - old['instructions'])
for site in ['ReactElement#63a10ef63408@0', 'retryNode#2bd39b956f0b@64']:
    print(site, cost(site, 'GetProperty'))
flat = rows('self')
assert sum(int(r['Ir']) for r in flat) == total
print('first five', *(sum(int(r[k]) for r in flat[:5]) for k in ('Ir', 'period')))

# Manual x86-64 boundaries in flush.tsv, following the 044 loop.tsv method.
assert proof['generated_text'] == 'b57560cec066daf243e49639aba552b448ffb21e93f3cdb3b423bfb77c9b616e'
pc = {int(r['pc'],16):int(r['self_Ir']) for r in rows('flush')}
n = pc[0x23acba]
slow = sum(int(r['calls']) for r in rows('edges')
           if r['from']=='flushSubtree#direct' and r['to']=='AllocateRawSlow')
blocks = [(0x23a7e0,'header moves and comparison'), (0x23acba,'method load'),
          (0x23acf0,'element load'), (0x23ad94,'save and check closure'),
          (0x23ae3a,'append and restore'), (0x23b2a7,'increment and back edge'), (0x23b2c3,None)]
with (out / 'loop.tsv').open('w') as f:
    print('first_pc','last_pc','work','hot_path_insns','self_Ir',sep='\t',file=f)
    for (start, label),(end, _) in zip(blocks,blocks[1:]):
        # Include the fast allocation sequence skipped on the slow allocation trips.
        hot = {k:v for k,v in pc.items() if start <= k < end and v >= n-slow}
        print(hex(min(hot)),hex(max(hot)),label,len(hot),sum(hot.values()),sep='\t',file=f)

profile = s / 'work/replay/work/profile.json'
if profile.exists():
    functions = json.loads(profile.read_text())['functions']
    slots = {'ReactElement#63a10ef63408':'0', 'retryNode#2bd39b956f0b':'13', 'exports.createElement#2cf627f96817':'31'}
    selected = {f+' slot '+i:functions[f]['slots'][i] for f,i in slots.items()}
    (out / 'feedback.json').write_text(json.dumps(selected,indent=2)+'\n')
