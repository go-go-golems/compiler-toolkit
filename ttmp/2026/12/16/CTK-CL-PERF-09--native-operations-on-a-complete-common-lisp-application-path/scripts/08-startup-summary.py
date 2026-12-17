"""Validate first-report scope and separate wall time on the native link path."""
import argparse
import json
from pathlib import Path
import runpy

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'07-drive.py'))
warm = runpy.run_path(str(here/'03-summary.py'))
ops = driver['ops']


def verify(path):
    first,*workers = [json.loads(line) for line in path.read_text().splitlines()]
    build = first['build']
    ops['events']['verify_row'](build)
    profile = ops['protocol']['check_counts'](first['vm'])
    assert first['cohort']==ops['select'](profile,False)
    assert [(w['choice'],w['rotation'],w['position']) for w in workers]==list(driver['schedule'](True))
    reference = None
    for worker in workers:
        assert worker['entries']==([] if worker['choice']=='vm' else first['cohort'])
        for key in ('source','image','inputs','label','commit'): assert worker[key]==build[key],key
        pools = worker['blocks'][0]['before']['profile']['pools']
        if worker['choice']!='vm':
            selected = [(p['file'],p['start'],p['functions']) for p in pools]
            if reference is None: reference = selected
            assert selected==reference
        yield driver['summarize'](worker,True)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path)
    parser.add_argument('--pairs',action='store_true')
    args = parser.parse_args()
    rows = list(verify(args.file))
    if args.pairs:
        warm['pairs'](rows,[('chars','base'),('all','chars'),('all','base'),('all','vm')])
    else:
        warm['prior']['display'](rows,False)
