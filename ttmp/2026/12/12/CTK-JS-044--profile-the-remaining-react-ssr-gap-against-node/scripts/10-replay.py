"""Offline feasibility test against the captured Ignition graph. Does not compile or execute JS."""
import csv, gzip, json
from pathlib import Path

s = Path(__file__).resolve().parent
out = s.parent/'sources'
with gzip.open(s/'work/capture/c/stages.json.gz') as f:
    stages = json.load(f)['stages']
with (out/'sites.tsv').open() as f:
    sites = list(csv.DictReader(f, delimiter='\t'))

def cost(keys, target):
    rows = [r for r in sites if r['site'] in keys and r['target']==target]
    return [sum(int(r[k]) for r in rows) for k in ('calls', 'inclusive_Ir')]

# Limit the trial to a packed, all-computed literal with ordered constant indices.
# The tested prefix allows smi constants and an unrelated named load. No other uses.
def match(ops, start, allow_load):
    literal = ops[start]
    slots = literal['attrs']['elements']
    if not slots or any(e['kind'] != 'computed' for e in slots):
        return []
    keys, stores = {}, []
    a = literal['ref']
    for v in ops[start+1:]:
        if v['block'] != literal['block']:
            break
        if v['op']=='smi':
            keys[v['ref']] = v['attrs']['value']
        elif v['op']=='get_named' and allow_load and a not in v['args']:
            continue
        elif (v['op']=='define_own_keyed' and v['args'][0]==a
              and a not in v['args'][1:] and not v['attrs'].get('set_name')
              and keys.get(v['args'][1])==len(stores)):
            stores.append(v)
            if len(stores)==len(slots):
                return stores
        else:
            break
    return []

trials = []
for st in stages:
    if st['track']!='ign':
        continue
    ops = st['ops']
    for i, literal in enumerate(ops):
        if literal['op'] != 'array_literal':
            continue
        direct = match(ops,i,False)
        stores = match(ops,i,True)
        t = dict(site=literal['site'], literal=literal['label'], strict=len(direct), unrelated_load_ok=len(stores))
        if stores:
            keys = {v['site'] for v in stores}
            calls, ir = cost(keys,'JSDefineOwnKeyed')
            initial, fill_ir = cost([literal['site']],'JSStoreLiteralElement')
            allocs, alloc_ir = cost([literal['site']],'JSAllocateArrayLiteral')
            assert calls == initial == allocs*len(stores)
            t.update(allocations=allocs, allocation_inclusive_Ir=alloc_ir, generic_calls=calls, generic_Ir=ir,
                     placeholder_calls=initial, placeholder_Ir=fill_ir,
                     same_helper_instead_Ir_delta=fill_ir-ir, also_skip_placeholders_Ir_delta=-ir)
            for track in ['ign','tjs']:
                values = next(x['ops'] for x in stages if x['fn']==st['fn'] and x['track']==track)
                t[track] = [v['site'].split('@')[-1]+' '+v['label'] for v in values if v['site'] in
                            {op['site'] for op in ops[i:ops.index(stores[-1])+1]}]
        trials.append(t)
(out/'literal-replay.json').write_text(json.dumps(trials,indent=2)+'\n')

# A separate, manually delimited disassembly of the hot back edge, tied to the exact profiled ELF.
assert json.loads((out/'proof.json').read_text())['generated_text']=='015362eb8f18201a5a99f12a75814fa9ad3ae22117103cf7d9652af58c146d9c'
with (out/'flush.tsv').open() as f:
    loop = {int(row['pc'],16):int(row['self_Ir']) for row in csv.DictReader(f, delimiter='\t')}
with (out/'edges.tsv').open() as f:
    slow = sum(int(r['calls']) for r in csv.DictReader(f, delimiter='\t')
               if r['from']=='flushSubtree#direct' and r['to']=='AllocateRawSlow')
with (out/'loop.tsv').open('w') as f:
    print('first_pc','last_pc','work','hot_path_insns','self_Ir',sep='\t',file=f)
    boundaries = [(0x238fe0,'length and comparison'), (0x239581,'method load'),
                  (0x2395b7,'index conversion and element load'), (0x23973e,'save and check closure'),
                  (0x2397ea,'append and restore'), (0x239c6f,'increment and back edge'), (0x239cd3,None)]
    for (lo,group),(hi,_) in zip(boundaries,boundaries[1:]):
        # Each hot PC runs once per body execution, except for exits and the rare slow allocation.
        n = loop[0x239581]
        counts = {pc:ir for pc,ir in loop.items() if lo<=pc<hi and ir>=n-slow}
        print(hex(min(counts)),hex(max(counts)),group,len(counts),sum(counts.values()),sep='\t',file=f)
