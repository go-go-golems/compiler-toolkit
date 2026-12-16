"""Summarize the uu allocator timings. Run with one or more .jsonl files."""
import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

for name in sys.argv[1:]:
    rows = [json.loads(line) for line in Path(name).read_text().splitlines()]
    cases = defaultdict(dict)
    times = defaultdict(lambda: defaultdict(list))
    for row in rows:
        if "order" in row:
            cases[row["name"]] = row
        elif "method" in row:
            values = times[row["name"]][row["method"]]
            assert row["r"] == len(values)
            values.append(row["perCorpusUs"])
    assert set(cases) == set(times) and times
    print(Path(name).name, rows[0])
    print('Microseconds per complete set of layouts, median [min, max]')
    for case, data in cases.items():
        print(case, 'functions', data["tables"], 'keys', data["checksum"])
        by_method = times[case]
        for key in data["order"]:
            values = by_method[key]
            assert len(values) == len(data["order"])
            print(f'  {key:>10} {statistics.median(values):10.2f} [{min(values):.2f}, {max(values):.2f}]')
        for other in ['original', 'distinct']:
            ratios = [a / b for a, b in zip(by_method["cursor"], by_method[other])]
            print(f'  cursor / {other} median {statistics.median(ratios):.3f}, smaller in {sum(x < 1 for x in ratios)}/{len(ratios)}')
