"""Run the previous negative suites and check the additional profile contract."""
import json
from pathlib import Path
import runpy
import subprocess
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
check = runpy.run_path(str(here / '02-compare.py'))
join = check['join']
subprocess.run([sys.executable, join['reference'] / 'scripts/15-receipt.py'], check=True)
subprocess.run([sys.executable, Path(join['__file__']).with_name('02-negative.py')], check=True)


def reject(description, fn):
    try:
        fn()
    except AssertionError:
        print('REJECTED', description)
        return
    raise AssertionError(description)


with TemporaryDirectory() as temp:
    path = Path(temp)
    labels = check['profiles']
    for name, source in check['controls'].items():
        check['project'](name, source, path/name, labels)
    old, new = path/'r8844', path/'r10231'
    assert join['compare'](old, new, labels) == []
    reject('wrong request', lambda: check['project']('r8844', new, path/'bad', labels))
    reject('regular native substituted for stack', lambda: check['coverage'](new/'15-native-x64', True))
    # Change a regenerated projection only. An omitted name must not turn into
    # a success, even when every actually evaluated answer matches.
    table = new/'15-native-x64.tsv'
    text = table.read_text()
    table.write_text(text.replace('omitted-by-doit\tomitted', 'omitted-by-doit\tpass', 1))
    changes = join['compare'](old, new, ['native-x64'])
    assert changes == [('native-x64','LOAD-PATHNAME.1','status','omitted','pass')], changes
    print('DETECTED', changes)
    print('Verified archived profiles, omission detection and profile separation')

    # Model one malformed chapter at a time in the temporary projection.
    # Rejecting the first chapter alone keeps these controls inexpensive.
    summary = (new/'15-native-x64.txt')
    fields = summary.read_text().splitlines()
    first = json.loads(fields[5][8:])
    rows = join['indexed'](table)
    samples = [[n,8192,0,0,0,0,0] for n,r in rows.items() if r['chapter'] == first['chapter']]
    for problem, invalid in [('missing', samples[1:]), ('reordered', samples[::-1]),
                             ('budget', [[samples[0][0],0,0,0,0,0,0], *samples[1:]])]:
        first['samples'] = invalid
        summary.write_text('CHAPTER ' + json.dumps(first) + '\n')
        reject(problem + ' stack sample', lambda: check['coverage'](new/'15-native-x64', True))
