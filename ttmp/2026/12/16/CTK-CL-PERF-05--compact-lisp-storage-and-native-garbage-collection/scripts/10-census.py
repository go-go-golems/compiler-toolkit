"""Read diagnostic Gate logs. The controller tracks intervals including the final explicit collection."""
import json
import sys
from pathlib import Path

sources = Path(__file__).resolve().parent.parent/'sources'
request = sys.argv[1]
summaries = []
for arch in ['x64','arm64']:
    records = (sources/f'{request}-{arch}.txt').read_text().splitlines()
    assert records[0].endswith('its items passed')
    rows = [json.loads(r.split(' | CENSUS ',1)[1]) for r in records if ' | CENSUS ' in r]
    assert len(rows)==40
    for heap in ['Heap','NativeHeap']:
        for engine in ['vm','native']:
            chosen = [r for r in rows if (r['arch'],r['heap'],r['engine'])==(arch,heap,engine)]
            assert [r['name'] for r in chosen]=='loaded numeric counter visitor parser wide escaped bytes defaults endpoint'.split()
            kinds = sorted({k for r in chosen for k in r['byKind']})
            print(arch,heap,engine,'from warmup through final explicit collection')
            print('kind','initial_words','objects','allocated_words','freed_words','moved_words','final_words',sep='\t')
            summary={}
            for kind in kinds:
                start,*interval = [r['byKind'].get(kind,{}) for r in chosen]
                initial = start.get('live',0)
                final = interval[-1].get('live',0)
                sums = [sum(r.get(k,0) for r in interval) for k in ['objects','allocated','freed','moved']]
                assert initial+sums[1]-sums[2]==final
                summary[kind]=sums[:2]
                print(kind,initial,*sums,final,sep='\t')
            summaries.append(summary)
            totals = [sum(r[k] for r in chosen[1:]) for k in ['objects','allocated','freed','moved']]
            assert totals[0]==20572
            print('TOTAL',chosen[0]['live'],*totals,chosen[-1]['live'],sep='\t')
assert all(r==summaries[0] for r in summaries)
