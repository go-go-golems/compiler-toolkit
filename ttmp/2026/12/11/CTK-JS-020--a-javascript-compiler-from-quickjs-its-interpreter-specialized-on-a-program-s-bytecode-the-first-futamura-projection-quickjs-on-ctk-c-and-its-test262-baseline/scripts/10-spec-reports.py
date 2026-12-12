#!/usr/bin/env python3
"""10-spec-reports.py — CTK-JS-020: what each corpus program's specialized build did, from the newest report.json of
apps/qjs/out/corpus/spec/<program>/: functions, stubs, functions specialized, and the reasons of the others.
  usage: 10-spec-reports.py APPS_QJS/out/corpus/spec [--reasons]"""
import collections, glob, json, os, sys
root = sys.argv[1]
tot, why = collections.Counter(), collections.Counter()
for d in sorted(os.listdir(root)):
    rs = sorted(glob.glob(f'{root}/{d}/*-spec-*/report.json'), key=os.path.getmtime)
    if not rs:
        print(f'{d:16} no build'); tot['no build'] += 1; continue
    f = json.load(open(rs[-1]))['functions']
    sp = [x for x in f if x.get('specialized')]
    tot['programs'] += 1; tot['functions'] += len(f); tot['specialized'] += len(sp)
    notes = [f"{x['name']}: {x.get('refused') or x['why']}" for x in f if x.get('refused') or 'does not compile' in (x.get('why') or '')]
    for x in f:
        if not x.get('specialized'): why[x.get('refused') or x['why']] += 1
    print(f'{d:16} {len(sp)} of {len(f)} ' + '; '.join(notes)[:300])
print(dict(tot))
if '--reasons' in sys.argv:
    for k, n in why.most_common(): print(n, k)
