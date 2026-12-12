#!/usr/bin/env python3
"""08-test262-what-passes.py: what kind of test the passes of a test262 records file are (design doc §12).

A parse-negative test (`negative: phase: parse` or `early`) passes when compiling it gives a SyntaxError, which is
nearly always acorn's: it says nothing about scopes, the generator or ign. On native the runner records such a test as
passed without compiling anything. This splits the counts into those and the tests that run.

  python3 -I 08-test262-what-passes.py RECORDS.jsonl TEST262_DIR
RECORDS: the gate's results.jsonl of a test262/js job, or 03-test262-baseline.sh's records.jsonl.
"""
import collections, json, re, sys

records, root = sys.argv[1:3]
n = collections.Counter()
strings, native = collections.Counter(), collections.Counter()
for line in open(records):
    r = json.loads(line)
    engine, path = r['item'].split('/', 1)
    meta = re.search(r'/\*---(.*?)---\*/', open(f'{root}/test/{path}', encoding='utf8', newline='').read(), re.S)
    neg = re.search(r'negative:\s*[\r\n]+(?:\s+type:.*[\r\n]+)?\s+phase:\s*(\w+)', meta[1]) if meta else None
    kind = 'parse-negative' if neg and neg[1] in ('parse', 'early') else 'runs'
    n[engine, kind, 'total'] += 1
    n[engine, kind, 'pass'] += r['outcome'] == 'pass'
    e = r.get('error', '')
    if engine == 'ign' and e.startswith('uncaught String'):
        strings['/'.join(path.split('/')[:2]) + ' | ' + e[:60]] += 1
    if engine == 'native' and r['outcome'] != 'pass' and not e.startswith('fails on ign'):
        native[re.sub(r'\d+', 'N', e)[:60]] += 1
for engine in ('ign', 'native'):
    for kind in ('parse-negative', 'runs'):
        p, t = n[engine, kind, 'pass'], n[engine, kind, 'total']
        print(f'{engine:7} {kind:15} {p:6} of {t:6}  {100 * p / max(t, 1):.1f}%')
print('native failures not from ign:', sum(native.values()))
print('uncaught String on ign:')
for k, v in strings.most_common():
    print(f'  {v:4} {k}')
