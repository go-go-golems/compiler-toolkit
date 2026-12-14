"""Capture discovery and item identity from a public Git tree and a gate wait --json export."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

revision = '380d42b73e4b386bdd4364655ca130b03c3ba735'
destination = Path(__file__).resolve().parents[1] / 'sources'


def tree(sha, recursive=False):
    url = 'repos/tc39/test262/git/trees/' + sha + ('?recursive=1' if recursive else '')
    data = json.loads(subprocess.check_output(['gh', 'api', url]))
    if data['truncated'] or data['sha'] != sha:
        raise ValueError(f'Incomplete Git tree at {sha}')
    return data['tree']


def digest(items):
    return sha256(''.join(item + '\n' for item in sorted(items)).encode()).hexdigest()


def discovery():
    root = json.loads(subprocess.check_output(
        ['gh', 'api', 'repos/tc39/test262/git/commits/' + revision]))['tree']['sha']
    tests = next(entry for entry in tree(root) if entry['path'] == 'test')
    sections = {}
    for entry in tree(tests['sha']):
        if entry['type'] != 'tree':
            raise ValueError('Review new top-level test file ' + entry['path'])
        # The complete repository exceeds GitHub's recursive listing limit.
        paths = [entry['path'] + '/' + f['path'] for f in tree(entry['sha'], True)
                 if f['type'] == 'blob' and f['path'].endswith('.js')]
        sections[entry['path']] = dict(tree=entry['sha'], js=len(paths), pathsSha256=digest(paths))
    return sections


def evidence(request):
    # The historical request also included unrelated JS tests. Only the two
    # Test262 demands are inputs to this inventory.
    selected = [d for d in request['verdicts'] if d['suite'] == 'test262/js']
    if len(selected) != 2 or not all(d['ok'] for d in selected):
        raise ValueError('Expected complete Test262 results for both hosts')
    outcomes = {}
    for line in request['ledger']:
        if line['family'] != 'test262/js':
            continue
        result = outcomes.setdefault(line['arch'], {})
        if line['item'] in result or line['outcome'] not in ('pass', 'fail'):
            raise ValueError('Duplicate or incomplete result for ' + line['item'])
        result[line['item']] = line['outcome']
    x64 = outcomes['x64']
    if not x64 or x64 != outcomes['arm64']:
        raise ValueError('Record per-architecture results separately for this request')
    view = request['view']
    return dict(request=view['id'], tree=view['tree'], architectures=sorted(outcomes),
                items=len(x64), itemsSha256=digest(x64),
                failed=sorted(name for name, result in x64.items() if result == 'fail'))


if __name__ == '__main__':
    [request] = json.loads(Path(sys.argv[1]).read_text())
    record = dict(revision=revision, evidence=evidence(request), sections=discovery())
    (destination / 'test262-snapshot.json').write_text(json.dumps(record, indent=2) + '\n')
