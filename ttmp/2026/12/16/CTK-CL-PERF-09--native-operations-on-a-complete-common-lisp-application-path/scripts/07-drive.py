"""First native report from a restored application, decomposed by compiled pool."""
import json
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
ops = runpy.run_path(str(here/'02-drive.py'))
service = ops['service']


def schedule(timed):
    # One checked visit for each mode. Match all four PERF-09 positions for timings.
    for choice,rotation,position in ops['schedule']():
        if not choice.startswith('leader-') and (timed or rotation==0):
            yield choice,rotation,position


def summarize(row,timed):
    service['verify'](row)
    assert row['trial']=='check'
    first = row['blocks'][0]['before']['profile']
    assert all(b[k]['profile']==first for b in row['blocks'] for k in ('before','after'))
    pools = first['pools']
    assert len(pools)==row['closed']['linked']
    assert bool(pools)==(row['choice']!='vm')
    assert sum(p['bytes'] for p in pools)==row['blocks'][0]['before']['native']['liveBytes']
    values = dict(rotation=row['rotation'],position=row['position'],choice=row['choice'],
                  links=len(pools),functions=sum(p['functions'] for p in pools),
                  peak_words=sum(p['peakWords'] for p in pools),image_bytes=sum(p['bytes'] for p in pools),
                  peak_rss_mib=row['lifetime']['peak_rss_kib']/1024)
    if timed:
        total = sum(p['compileNs'] for p in pools)
        link = sum(p['linkNs'] for p in pools)
        assert first['firstNs']>=total>=link>=0
        assert all('midValues' not in p for p in pools)
        values.update(first_ms=first['firstNs']/1e6,compile_ms=total/1e6,link_ms=link/1e6,
                      lowering_and_bind_ms=(total-link)/1e6)
    else:
        assert 'firstNs' not in first and all('compileNs' not in p and 'linkNs' not in p for p in pools)
        values.update(mid_values=sum(p['midValues'] for p in pools))
    return values


def run(pinned,trial,label='check',commit='working-tree'):
    assert trial in ('check','measure')
    timed = trial=='measure'
    with ops['cases'](pinned,label,commit) as (worker,build,vm,leader,cohort):
        if timed: service['emit'](dict(build=build,vm=vm,cohort=cohort))
        reference = None
        for choice,rotation,position in schedule(timed):
            row = worker(choice,rotation,position,[] if choice=='vm' else cohort,'check','07-worker.mjs',trial)
            summary = summarize(row,timed)
            if choice!='vm':
                keys = [(p['file'],p['start'],p['functions']) for p in row['blocks'][0]['before']['profile']['pools']]
                if reference is None: reference = keys
                assert keys==reference
            if timed: service['emit'](row)
            else: print('COMPILER',json.dumps(summary,separators=(',',':')),flush=True)


if __name__=='__main__':
    run(Path(sys.argv[1]),*sys.argv[2:])
