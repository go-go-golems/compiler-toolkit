"""Cross the two existing scanners with the two program-name representations."""
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
perf = here.parents[1]/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
heap = runpy.run_path(str(perf/'52-drive.py'))
arms = dict(zip(heap['baseline']['engines'], ('js','js-names','c','c-names')))


def verify(rows, variants=arms):
    heap['verify'](rows, variants)
    snapshots, cycles, lengths = set(), set(), set()
    for row in rows[1:]:
        first = row['blocks'][0]['before']
        prep = first['preparation']
        assert first['heap'] == prep['before']
        assert 'preparation' not in row['blocks'][1]['before']
        if row['variant'] not in ('js','c'):
            evidence = prep['evidence']
            assert evidence['fields'] >= evidence['retained'] > 0 and evidence['pools'] > 0
            snapshots.add((evidence['pools'],evidence['fields']))
            if row['variant'] == 'js-list':
                assert evidence['fields'] == evidence['retained']
            else:
                lengths.add(evidence['retained'])
        else:
            assert 'evidence' not in prep
        if row['trial'] == 'measure':
            assert prep['elapsed_ns'] >= prep['charge_ns'] >= 0
        report, = [b for b in row['blocks'] if b['command']=='REPORT']
        cycles.add(tuple((c['index'], c['after']['usedWords'], c['after']['objects'])
                         for c in report['after']['intervals']))
    assert len(snapshots) == len(lengths) == 1
    assert len(cycles) == 1


if __name__ == '__main__':
    verify(heap['run'](Path(sys.argv[1]), *sys.argv[2:], arms=arms, worker=here/'05-pools.mjs'))
