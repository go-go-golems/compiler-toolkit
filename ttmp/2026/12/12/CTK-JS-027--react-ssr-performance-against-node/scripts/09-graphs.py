"""Read the final graph's data inputs from each trace-repl archive."""
from pathlib import Path
import json, gzip
s = Path(__file__).resolve().parent
with (s.parent/'sources/graphs.txt').open('w') as out:
    for fn in ['pushStartGenericElement', 'exports.createElement']:
        sites=json.loads((s.parent/'sources'/(fn+'.json')).read_text())['value']
        assert sites['graphs'] == 1
        path, = (s/'work'/fn/'v/turbo').glob('*.gz')
        phase=[p for p in json.load(gzip.open(path))['phases'] if p['type']=='graph'][-1]
        print(fn, path.name, phase['name'], file=out)
        nodes={n['id']:n['label'] for n in phase['data']['nodes']}
        def inputs(i):
            return [e['source'] for e in phase['data']['edges'] if e['target']==i and e['type']=='value']
        for i,label in nodes.items():
            if label=='LoadFieldByIndex':
                obj,index=inputs(i)
                source,=inputs(index)
                print(i,label,'receiver',obj,nodes[obj],'index',index,nodes[index],'<-',source,nodes[source],file=out)
        for r in sites['sites']:
            if not ('ForIn' in r['text'] or 'LoadFieldByIndex' in r['turbo'] or 'Word64Equal' in r['turbo'] or 'MaybeGrowFastElements' in r['turbo']): continue
            print(r['key'],r['text'],r['feedback'],'|',','.join(r['tjs']),'|',','.join(r['turbo']) or '-',file=out)
