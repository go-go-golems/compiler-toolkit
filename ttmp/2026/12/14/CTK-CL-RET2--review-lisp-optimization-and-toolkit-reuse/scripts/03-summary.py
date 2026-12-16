"""Summarize recorded observations. Never require identical binary output."""
from pathlib import Path
from collections import defaultdict
import json

trial = Path(__file__).resolve().parent.parent / 'sources' / 'ablation.txt'
rows = [json.loads(line[4:]) for line in trial.read_text().splitlines() if line.startswith('ROW ')]
print('set plan modules executed changed wasm-bytes')
for training in (True, False):
    groups = defaultdict(list)
    for row in rows:
        if row['training'] == training and row['target'] == 'web':
            groups[row['planName']].append(row)
    for key, group in groups.items():
        print('selection' if training else 'holdout', key, len(group),
              sum(r['executed'] for r in group), sum(bool(r['changes']) for r in group),
              sum(r['bytes'] for r in group))
    standard = {r['body']: r['bytes'] for r in groups['standard']}
    for key, group in groups.items():
        for r in group:
            diff = r['bytes'] - standard[r['body']]
            if diff:
                print(f"  {key} vs standard {diff:+d} bytes for {r['body']}")
