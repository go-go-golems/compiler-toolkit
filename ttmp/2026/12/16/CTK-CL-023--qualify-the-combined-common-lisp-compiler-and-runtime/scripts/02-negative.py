"""Exercise the cross-revision join after the receipt reader has verified its inputs."""
from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory

join = runpy.run_path(str(Path(__file__).with_name('02-compare.py')))
control = join['reference']/'sources'
profiles = join['profiles']
project = join['project']
compare = join['compare']


def rejected(check, scenario):
    try:
        check()
    except AssertionError:
        print('REJECTED',scenario)
    else:
        raise AssertionError(scenario)


with TemporaryDirectory() as one, TemporaryDirectory() as two:
    a,b = Path(one),Path(two)
    project('r8844',control,a,profiles)
    project('r8844',control,b,profiles)
    assert compare(a,b,profiles)==[]
    print('MATCH',len(profiles),'verified profiles')
    log = b/'15-native-arm64.txt'
    original = log.read_text()
    assert 'RNG SplitMix64 0' in original
    log.write_text(original.replace('RNG SplitMix64 0','RNG SplitMix64 1'))
    rejected(lambda:compare(a,b,['native-arm64']),'different initial generator state')
    log.write_text(original)
    rows = b/'15-native-arm64.tsv'
    old = rows.read_text()
    header, first, second, rest = old.split('\n',3)
    rows.write_text('\n'.join([header,second,first,rest]))
    rejected(lambda:compare(a,b,['native-arm64']),'same names in a different order')
    # Swap one success and one failure while retaining the aggregate total.
    source = old.splitlines()
    result = header.split('\t').index('result')
    moved = set()
    for index,line in enumerate(source[1:],1):
        fields = line.split('\t')
        state = fields[result]
        if state in ('pass','fail') and state not in moved:
            moved.add(state)
            fields[result] = 'fail' if state=='pass' else 'pass'
            source[index] = '\t'.join(fields)
    rows.write_text('\n'.join(source)+'\n')
    with redirect_stdout(StringIO()):
        changes = compare(a,b,profiles)
    assert len([r for r in changes if r[2]=='status'])==2
    assert len([r for r in changes if r[2]=='cross-profile'])==2
    print('DETECTED',changes)
    rows.write_text(old)
    failed = b/'15-native-arm64.json'
    reports = json.loads(failed.read_text())
    reports['FORMAT.E.26'] += ' changed'
    failed.write_text(json.dumps(reports))
    with redirect_stdout(StringIO()):
        changes = compare(a,b,profiles)
    assert [(r[1],r[2]) for r in changes]==[
        ('FORMAT.E.26','cross-profile'),('FORMAT.E.26','failure report changed')]
    print('DETECTED',changes)
    # An invocation count is diagnostic. A change must remain visible but
    # cannot invalidate a matched language outcome.
    failed.write_bytes((a/failed.name).read_bytes())
    fields = first.split('\t')
    calls = header.split('\t').index('native_invocations')
    fields[calls] = str(int(fields[calls])+1)
    rows.write_text('\n'.join([header,'\t'.join(fields),second,rest]))
    assert compare(a,b,['native-arm64'])==[]
    print('ACCEPTED equivalent results with a different native call count')
