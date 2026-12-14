"""Summarize the four measured Typed variants, preserving nested event identity."""
from collections import Counter, defaultdict
from pathlib import Path
import json

source = Path(__file__).resolve().parents[1] / 'sources' / 'ctk-arch-typed-fold-v1.jsonl'
rows = [json.loads(line) for line in source.read_text().splitlines()]
projects = defaultdict(dict)
for row in rows:
    if 'project' in row:
        projects[row['project']][tuple(row['disabled'])] = row

early, late = '1:fold', '4:fold'
variants = [(), (early,), (late,), (early, late)]
assert len(projects) == rows[-1]['projects']
assert all(set(builds) == set(variants) for builds in projects.values())

def visit(build, slot):
    # fold.rules is nested under fold. Its own activity does not count
    # as a second invocation of the scheduling decision under study.
    event, = (v for v in build['visits'] if v['slot'] == slot and v['pass'] == 'fold')
    assert event['runs'] == 1
    return event

print('projects', len(projects))
for idx, disabled in enumerate(variants):
    items = [p[disabled] for p in projects.values()]
    print('omit', disabled or 'none')
    print('  agreement', sum(r['check']['agree'] for r in items), 'inconclusive',
          sum(r['check']['inconclusive'] for r in items), 'of', sum(r['check']['cases'] for r in items))
    for slot in (early, late):
        if slot in disabled:
            continue
        events = [visit(row, slot) for row in items]
        spent = [sum(v['self'] for v in item['visits'] if v['slot'] == slot) for item in items]
        quiet = [(item['project'], ms) for item, event, ms in zip(items, events, spent) if not event['changed']]
        print(' ', slot, 'changes', sum(e['changed'] for e in events), 'of', len(events))
        print('    instrumented total ms', round(sum(spent), 3), 'on unchanged modules',
              round(sum(ms for _, ms in quiet), 3), 'largest unchanged', max(quiet, key=lambda pair: pair[1]))
        print('    changing modules', [item['project'] for item, e in zip(items, events) if e['changed']])
    delta = {name: p[disabled]['size'] - p[()]['size'] for name, p in projects.items()}
    print('  code bytes', sum(row['size'] for row in items),
          dict(Counter('same' if d == 0 else 'larger' if d > 0 else 'smaller' for d in delta.values())))
    print('  nonzero deltas', {name: d for name, d in delta.items() if d})
    print('  fresh builds ms', rows[-1]['milliseconds'][idx])
print('late fold becomes active without early fold',
      [name for name, p in projects.items() if visit(p[(early,)], late)['changed'] and not visit(p[()], late)['changed']])
print('neither individual removal changes size, joint removal does',
      [name for name, p in projects.items() if p[()]['size'] == p[(early,)]['size'] == p[(late,)]['size']
       and p[(early, late)]['size'] != p[()]['size']])
print('projects with inconclusive cases',
      [name for name, p in projects.items() if any(r['check']['inconclusive'] for r in p.values())])
