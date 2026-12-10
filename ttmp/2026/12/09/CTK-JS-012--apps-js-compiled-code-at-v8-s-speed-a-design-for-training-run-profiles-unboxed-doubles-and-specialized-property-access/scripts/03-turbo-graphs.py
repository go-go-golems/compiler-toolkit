# 03-turbo-graphs.py — for each Turbolizer JSON: the inlined functions, and in the last sea-of-nodes graph phase the live nodes
# whose opcode matches a pattern, counted. usage: python3 -I 03-turbo-graphs.py DIR [regex]
import sys, json, os, re, collections
d = sys.argv[1]; pat = re.compile(sys.argv[2] if len(sys.argv) > 2 else r'Float64|Int32|Word32|Call|Allocate|Check|LoadField|StoreField|Speculative|Number|ChangeInt|Change|Deoptimize')
for f in sorted(os.listdir(d)):
    if not f.endswith('.json'): continue
    j = json.load(open(os.path.join(d, f)))
    srcs = j.get('sources', {})
    inl = [srcs.get(str(v.get('sourceId')), {}).get('functionName', '?') for v in j.get('inlinings', {}).values()]
    graphs = [p for p in j['phases'] if p.get('type') == 'graph']
    last = graphs[-1]
    nodes = [n for n in last['data']['nodes'] if n.get('live', True)]
    c = collections.Counter(n['opcode'] for n in nodes if pat.search(n['opcode']))
    calls = collections.Counter(n['label'] for n in nodes if n['opcode'] == 'Call')
    print(f'== {f}: {j["function"]["functionName"] or "(anonymous)"}; inlined: {inl or "none"}; phase {last["name"]}: {len(nodes)} live nodes')
    print('   ', ', '.join(f'{k} {v}' for k, v in sorted(c.items())))
    for k, v in calls.items(): print('    call', k, v)
