"""Extract data edges from the two saved JS-027 trace-repl graphs. No recapture."""
from pathlib import Path
import gzip, json, re
ticket = Path(__file__).resolve().parents[1]
old, = ticket.parent.glob('CTK-JS-027--*')
for fn, branch, offsets in [
        ('pushStartGenericElement', 103, (30, 40, 51, 56, 66)),
        ('exports.createElement', 111, (38, 48, 59, 64, 107))]:
    # The JSON file is the trace-repl query output. Its CTK stage is historical.
    rows = json.loads((old/'sources'/(fn+'.json')).read_text())['value']
    assert rows['graphs'] == 1
    if fn == 'exports.createElement': print()
    print(fn)
    for row in rows['sites']:
        if int(row['key'].split('@')[-1]) in offsets:
            print(row['key'], row['text'], row['feedback'])
    path, = (old/'scripts/work'/fn/'v/turbo').glob('*.json.gz')
    phases = json.load(gzip.open(path))['phases']
    for phase in phases:
        if phase['name'] not in ['V8.TFBytecodeGraphBuilder','V8.TFInlining']:
            continue
        data = phase['data']
        nodes = {n['id']: n for n in data['nodes']}
        def inputs(i):
            return [e['source'] for e in data['edges'] if e['target']==i and e['type']=='value']
        def emit(i):
            n = nodes[i]
            origin = n.get('origin') or {}
            where = 'bytecode '+str(origin['bytecodePosition']) if 'bytecodePosition' in origin else 'node '+str(origin.get('nodeId'))
            label = re.sub(r'0x[0-9a-fA-F]+', '<addr>', n['label'])
            print(i, label, "inputs", inputs(i), "from", where, *([origin["reducer"]] if origin.get("reducer") else []))
        print(phase['name'])
        condition, = inputs(branch)
        assert nodes[branch]['opcode'] == 'ToBoolean'
        ids = {branch, condition}
        for i,n in nodes.items():
            if n['opcode'] in ['JSForInNext', 'LoadFieldByIndex'] or '#call>' in n['label']:
                ids.add(i)
            if n['opcode']=='LoadFieldByIndex':
                ids.update(inputs(i))
            if n['opcode']=='CheckMaps' and any('JSFunction hasOwnProperty' in nodes[x]['label'] for x in inputs(i)):
                ids.update([i,*inputs(i)])
            if 'JSFunction call ' in n['label']:
                ids.add(i)
        for i in sorted(ids):
            emit(i)
        if phase['name']=='V8.TFInlining':
            assert '<true>' in nodes[condition]['label']
        else:
            assert nodes[condition]['opcode']=='JSCall'
