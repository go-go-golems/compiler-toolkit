"""Run the heap study on the portable scanner with and without priming."""
from pathlib import Path
import runpy
import sys

heap = runpy.run_path(str(Path(__file__).with_name('52-drive.py')))
arms = dict(zip(heap['baseline']['engines'], ('auto','prime','auto-large','prime-large')))


def verify_preparation(rows):
    for row in rows[1:]:
        first = row['blocks'][0]['before']
        prep = first['preparation']
        prime = row['variant'].startswith('prime')
        assert row['closed']['scans'] == 0
        assert first['heap']['collections'] - prep['before']['collections'] == int(prime)
        assert all('preparation' not in b['after'] for b in row['blocks'])
        assert 'preparation' not in row['blocks'][1]['before']
        if prime:
            event = first['intervals'][-1]
            assert event['before'] == prep['before'] and event['after'] == first['heap']
        else:
            assert first['heap'] == prep['before']
        if row['trial'] == 'measure':
            assert prep['elapsed_ns'] >= prep['charge_ns'] >= 0
            if prime:
                assert 0 < event['duration_ns'] <= prep['charge_ns']
        else:
            assert 'elapsed_ns' not in prep and 'charge_ns' not in prep


if __name__ == '__main__':
    verify_preparation(heap['run'](Path(sys.argv[1]), *sys.argv[2:], arms=arms))
