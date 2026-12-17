"""Rotate six program configurations using the exact CL-022 arithmetic source."""
from pathlib import Path
import runpy

scripts = Path(__file__).resolve().parents[2] / 'CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts'
study = runpy.run_path(str(scripts / '03-paired.py'))
engines = ['vm', 'combined', 'helper', 'helper-entry', 'helper-baseline', 'sbcl']


def observe(engine, name, n, row):
    if name != 'numeric' or engine in ('combined','vm','sbcl'):
        return study['observe'](engine, name, n, row)
    counters, count = row['counters'], row['count']
    if engine == 'helper-entry' and counters['linked']:
        # Numeric's first execution activates a pending helper. Its guard
        # must miss once, then the ordinary path makes n calls to that helper.
        assert count == 1 and counters['linked'] == 2, counters
        assert counters['kernelHits'] == n and counters['kernelMisses'] == 1, counters
        assert counters['invocations'] > n, counters
    else:
        assert counters['kernelHits'] == counters['invocations'] == counters['regions'] == count, counters
        assert counters['kernelMisses'] == 0 and row['requests']['done'] == count, row
    if study['check']:
        print('CHECK', engine, name, n, count, row['checksum'], counters, flush=True)


if __name__ == '__main__':
    study['run'](engines, ['combined','helper','helper-baseline'], observe)
