"""Compare semantic counts from the two original checks modes on each host."""
import json
from pathlib import Path

out = Path(__file__).resolve().parents[1]/'sources'


def records(machine, marker):
    lines = (out/('05-'+machine+'.txt')).read_text().splitlines()
    assert lines[0].startswith('r10172 cl/loop-edges') and lines[0].endswith('its items passed')
    return [json.loads(line.split(marker,1)[1]) for line in lines if line.startswith('    | '+marker)]


source, = records('sbcl','MATRIX ')
sbcl, = records('sbcl','SBCL ')
assert sbcl==source['cases']==3*source['values']**2*source['operators']
print('SBCL',source)
witness = None
for machine in ['x64','arm64']:
    assert records(machine,'MATRIX ')==[source,source]
    visits = records(machine,'ENGINE ')
    assert [r['name'] for r in visits]==['vm','ordinary','native','web']*2
    for row in visits:
        fields = row['counts']
        assert len(fields)==source['operators']
        assert all(sum(c.values())==3*source['values']**2 for c in fields.values())
        assert (row['invocations']==0)==(row['name']=='vm')
        if row['name'] in ('native','web'):
            if witness is None:
                witness = fields
            assert fields==witness
            assert all(c['hits'] and c['misses'] and not c['ordinary'] for c in fields.values())
        else:
            assert all(c['ordinary']==3*source['values']**2 for c in fields.values())
        print(machine,row['name'],row['invocations'],*(sum(c[k] for c in fields.values())
            for k in ('ordinary','hits','misses')))
for name, fields in witness.items():
    print(name,fields['hits'],fields['misses'])
