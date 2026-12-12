"""Use the original symbol resolver on the matched six-render pair."""
from pathlib import Path
import runpy, json
s = Path(__file__).resolve().parent
old = next((s.parents[2]/'11').glob('CTK-JS-023--*/scripts'))
costs = runpy.run_path(str(old/'07-cost.py'))['costs']
base = old/'pinned'
out = s.parent/'sources'
rows = [costs(str(d/'react-ssr6')) for d in (base, s/'work')]
with (out/'costs.tsv').open('w') as f:
    def emit(*cols): print(*cols, sep='\t', file=f)
    emit('self Ir','base','terminal','saved')
    def pair(label,a,b): emit(label,a,b,a-b)
    pair('total',*(sum(a.values()) for a,b,c in rows))
    for name in dict.fromkeys([k for k,v in rows[0][0].most_common(35)] + ['CollectGarbage','ForInNext','JSGetKeyed','StringAdd','Flatten','FillMapCell']):
        pair(name,*(a[name] for a,b,c in rows))
    emit('caller','callee','base calls','terminal calls','base inclusive Ir','terminal inclusive Ir')
    for (i,j),n in rows[0][1].most_common():
        if j in ('ForInEnumerate','GenericStrictEqual','JSGetKeyed','ArrayPrototypePush','CollectGarbage','StringEqual','SortedDictionaryEntries','OwnPropertyKeys','AddElement','CallFunction','ForInNext') and (i.startswith(('push','exports.createElement','Row','ForIn','OwnProperty','AllocateWords')) or j in ('ForInEnumerate','CollectGarbage')):
            emit(i,j,*(b[i,j] for a,b,c in rows),*(c[i,j] for a,b,c in rows))
    for name in ['ForInEnumerate','GenericStrictEqual','JSGetKeyed','CollectGarbage','StringEqual','AddElement','CallFunction','FillMapCell']:
        emit('all',name,*(sum(n for (i,j),n in b.items() if j==name) for a,b,c in rows))
with (out/'training.txt').open('w') as f:
    p = json.loads((base/'react-ssr.json').read_text())
    for k,fn in p['functions'].items():
        if k.split('#')[0] in ('pushStartGenericElement','pushStyleAttribute','pushAttribute','exports.createElement','Row'):
            for slot,v in fn['slots'].items():
                if v['kind']=='keyed-load' or v['op']=='add':
                    print(k,slot,json.dumps(v),file=f)
                    if k.startswith('pushStartGenericElement') and v['kind']=='keyed-load':
                        for r in v['receivers']: print(r['map'],p['maps'][r['map']],file=f)
with (out/'keyed.tsv').open('w') as f:
    alt=costs(str(s/'work/keyed/react-ssr6'))
    print('metric','base','string-key fallback',sep='\t',file=f)
    for k in ('total Ir','JSGetKeyed','ForInEnumerate','CallFunction','LoadICMiss'):
        print(k,*(sum(a.values()) if k=='total Ir' else sum(n for (i,j),n in b.items() if j==k) for a,b,c in [rows[0],alt]),sep='\t',file=f)
    print('HTML length and hash',*(p.read_text().strip() for p in [base/'react-ssr6.actual',s/'work/keyed/actual']),sep='\t',file=f)
    assert (s/'work/actual').read_bytes()==(base/'react-ssr6.actual').read_bytes()
