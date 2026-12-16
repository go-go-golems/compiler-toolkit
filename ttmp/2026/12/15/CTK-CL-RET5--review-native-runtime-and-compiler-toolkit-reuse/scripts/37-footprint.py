"""Summarize one or more saved census logs, including gate log output."""
import json
import sys
from pathlib import Path

for path in map(Path, sys.argv[1:]):
    rows = [json.loads('{' + s.partition('{')[2]) for s in path.read_text().splitlines()
            if '{"scope":' in s or '{"route":' in s or '{"arch":' in s]
    scopes = [r for r in rows if 'scope' in r]
    routes = [r for r in rows if 'route' in r]
    assert len(rows) == 1 + len(scopes) + len(routes) and scopes and routes

    def total(key):
        return sum(r[key] for r in scopes)

    print(path.name, rows[0]['arch'], rows[0]['node'])
    print('  Lisp functions, sites, distinct arrays, functions eligible for reuse and linked units',
          total('functions'), total('groups'), total('distinctGroups'), total('improved'), total('units'))
    for field, before, after in [('lexical', 'naive', 'installed'), ('array', 'reserved', 'actual')]:
        old, new = total(before), total(after)
        print(f'    {field} bytes, unique control {old}, installed {new}, saved {old-new} ({1-new/old:.2%})')
    print('    requests, invocations, tagged bytes in, out and combined',
          total('requests'), total('invocations'), total('inputs'), total('outputs'), total('inputs') + total('outputs'))
    for r in routes:
        print(f'  Scheme {r["route"]} bytes, unique control {r["naive"]}, installed {r["installed"]},'
              f' saved {r["naive"] - r["installed"]} ({1-r["installed"]/r["naive"]:.2%})')
