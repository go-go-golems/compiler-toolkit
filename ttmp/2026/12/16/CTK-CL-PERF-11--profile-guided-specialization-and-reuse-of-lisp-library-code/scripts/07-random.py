"""Hold the image and event text fixed. Compare VM work after a random-state assignment."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import runpy
import shutil
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
perf8 = here.parents[1]/'CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts'
census = runpy.run_path(str(perf8/'01-drive.py'))
service, events = census['service'], census['events']


def execute(pinned):
    with TemporaryDirectory(prefix='ctk-profile-random-') as tmp:
        image = Path(tmp)/'image'
        events['prepare'](image, pinned)
        build = events['observe'](image, 'build', -1, 0, 'check', 'random-state', 'working-tree', service['producer'])
        events['verify_row'](build)
        print('IMAGE', build['image'])
        profiles = []
        # Counter endpoints, adjacent counter and a fresh repeat of the first.
        for index, counter in enumerate((0, 1, 2**64-1, 0)):
            root = Path(tmp)/str(index)
            shutil.copytree(image, root)
            packet = service['consumer'](root, 'vm', 'check', 0, here/'07-random.mjs', [str(counter)])
            assert build['image'] == sha256((root/'app.core').read_bytes()).hexdigest()
            data = dict(engine='vm', trial='check', position=0, source=build['source'], inputs=build['inputs'],
                        image=build['image'], **packet)
            profile = census['check_counts'](data)
            profiles.append(profile)
        assert profiles[0] == profiles[-1], 'the repeated control changed'
        by_file = []
        for profile in profiles:
            rows = Counter()
            for row in profile['rows']:
                rows[row['span']['file']] += row['vm']
            by_file.append(rows)
        print('ORDER 0 1 18446744073709551615 0')
        for field in ['entries', 'vm', 'host']:
            print('TOTAL', field, *(p[field] for p in profiles))
        print('DIRECT RANDOM', *(sum(r['direct'].get('RANDOM', 0) for r in profile['rows']) for profile in profiles))
        changed = set()
        for file in sorted(set().union(*by_file)):
            values = [each[file] for each in by_file]
            if len(set(values)) > 1:
                changed.add(file)
                print('DISPATCH', file, *values)
        print('OTHER', *(sum(n for k, n in rows.items() if k not in changed) for rows in by_file))
        print('LEADERS', *(sorted((r['program'] for r in sorted(p['rows'], key=lambda f: -f['vm'])[:2]))
                           for p in profiles))


if __name__ == '__main__':
    execute(Path(sys.argv[1]))
