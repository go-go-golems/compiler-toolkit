"""Reconstruct the frozen relation and verify the full identity of each result."""
from pathlib import Path
from hashlib import sha256
import json

here = Path(__file__).resolve().parent
input_file = here.parent/'sources/00-modules.json'
fingerprint = '3d9bc51395d507aeb0cc66df11da02a5bf0d97c41b5e5a9ba96d29e72aaa847f'
assert sha256(input_file.read_bytes()).hexdigest() == fingerprint
data = json.loads(input_file.read_bytes())
graphs = {
    'control': (5, [(0,1),(1,2),(2,1),(3,1)]),
    'modules': (len(data['names']), data['edges']),
}


def answers(n, edges):
    # Reflexive transitive closure, adding one allowed intermediate per pass.
    rows = [1 << i for i in range(n)]
    for u,v in edges:
        rows[u] |= 1 << v
    for k in range(n):
        for i in range(n):
            if rows[i] & (1 << k):
                rows[i] |= rows[k]
    for i in range(n):
        affected = [j for j in range(n) if rows[j] & (1 << i)]
        component = [j for j in affected if rows[i] & (1 << j)]
        value = (sum(affected) + len(affected)) * (1 + n*n) + sum(component) + len(component)
        yield dict(module=i, affected=affected, component=component, value=value)


def lists(ids):
    return '(' + ' '.join(map(str,ids)) + ')'


def source(name):
    n, edges = graphs[name]
    definitions = f"(defvar *module-count* {n})\n(defvar *edges* '(" + '\n'.join(map(lists, edges)) + '))\n'
    return definitions + (here/'02-impact.lisp').read_text()


def oracle(name):
    result = list(answers(*graphs[name]))
    if name == 'control':
        assert [(r['affected'],r['component']) for r in result] == [
            ([0],[0]), ([0,1,2,3],[1,2]), ([0,1,2,3],[1,2]), ([3],[3]), ([4],[4])]
    return result


def response(op, row):
    text = '(' + lists(row['affected']) + ' ' + lists(row['component']) + ')' if op == 'FULL' else str(row['value'])
    return (text + '\n').encode('ascii')


def identities(name):
    rows = oracle(name)
    def digest(op):
        return sha256(b''.join(response(op, r) for r in rows)).hexdigest()
    return dict(source=sha256(source(name).encode('ascii')).hexdigest(),
                full=digest('FULL'),report=digest('REPORT'),count=len(rows),
                sweep=sum(r['value'] for r in rows),
                affected=sum(len(r['affected']) for r in rows),
                components=len({tuple(r['component']) for r in rows}),
                largest=max(len(r['component']) for r in rows))


if __name__ == '__main__':
    print(json.dumps({name:dict(identity=identities(name),rows=oracle(name))
                      for name in graphs},separators=(',',':')))
