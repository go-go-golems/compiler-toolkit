"""Audit matched service responses and show worker-level distributions and differences."""
from pathlib import Path
from statistics import median
import argparse
import json
import runpy

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'02-drive.py'))
prior = runpy.run_path(str(driver['prior']/'02-read.py'))
service = driver['service']
report = driver['report']


def audit(path):
    first,*workers = [json.loads(line) for line in path.read_text().splitlines()]
    build = first['build']
    driver['events']['verify_row'](build)
    profile = driver['protocol']['check_counts'](first['vm'])
    assert first['leader']==driver['select'](profile,True)
    assert first['cohort']==driver['select'](profile,False)
    actual = [(r['choice'],r['rotation'],r['position']) for r in workers]
    assert actual==list(driver['schedule']()),actual
    for row in workers:
        for k in ('source','image','inputs','label','commit'):
            assert row[k]==build[k],(row['choice'],k)
        assert row['trial']=='measure'
        target = 'leader' if row['choice'].startswith('leader-') else 'cohort'
        selected = [] if row['choice']=='vm' else first[target]
        assert row['entries']==selected
        assert row['engine']==('vm' if row['choice']=='vm' else 'entry')
        assert all('profile' not in b[k] for b in row['blocks'] for k in ['before','after'])
        service['verify'](row)
    return workers


def summarize(row):
    result = prior['metrics'](row)
    b = report(row)
    x,y,n = b['before'],b['after'],b['verified']
    for k in ('entries','fast','misses','steps'):
        result[k] = (y['native'][k]-x['native'][k])/n
    def calls(end):
        return end['native']['requests'].get('call',0)
    result['call_requests'] = (calls(y)-calls(x))/n
    result['marked_requests'] = len(y['marks'])
    result['ping_ms'] = next(p['elapsed_ns']/1e6 for p in row['blocks'] if p['command']=='PING')
    return result


def pairs(rows,comparisons=None):
    print('candidate','reference','metric','reference_median','candidate_median',
          'paired_delta','low','high','negative','n',sep='\t')
    if comparisons is None:
        comparisons = [('leader-all','leader-base'),('chars','base'),('all','chars'),('all','base'),('all','vm')]
    for goal,base in comparisons:
        groups = {p:{r['rotation']:r for r in rows if r['choice']==p} for p in (goal,base)}
        assert groups[goal].keys()==groups[base].keys()
        for key in list(rows[0])[3:]:
            a,b=([groups[k][i][key] for i in sorted(groups[k])] for k in (base,goal))
            diff = [y-x for x,y in zip(a,b)]
            print(goal,base,key,median(a),median(b),median(diff),min(diff),max(diff),
                  sum(d<0 for d in diff),len(diff),sep='\t')


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input',type=Path)
    parser.add_argument('--pairs',action='store_true')
    args = parser.parse_args()
    rows = [summarize(r) for r in audit(args.input)]
    if args.pairs:
        pairs(rows)
    else:
        prior['display'](rows,False)
