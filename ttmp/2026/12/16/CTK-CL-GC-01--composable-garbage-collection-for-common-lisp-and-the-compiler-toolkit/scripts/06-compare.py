"""Match compiler, image, work and results before comparing scanner policies."""
from pathlib import Path
from statistics import median
import json
import runpy
import sys

here = Path(__file__).resolve().parent
driver = runpy.run_path(str(here/'05-drive.py'))
service = runpy.run_path(str(driver['perf']/'53-summary.py'))
summary = service['summary']


def workers(path, variants=driver['arms']):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    driver['verify'](rows, variants)
    assert rows[1]['trial'] == 'measure'
    for row in rows[1:]:
        report, = [b for b in row['blocks'] if b['command'] == 'REPORT']
        ping, = [b for b in row['blocks'] if b['command'] == 'PING']
        stats = service['worker'](row, report)
        prep = row['blocks'][0]['before']['preparation']
        yield dict(stats, ping_us=summary['worker'](row,ping)['median_us'],
                   **prep.get('evidence', dict.fromkeys(('pools','fields','retained'),0)))


def pairs(work, comparisons=(('js','js-names'),('c','c-names'))):
    for base, candidate in comparisons:
        left = {r['rotation']:r for r in work if r['variant'] == base}
        right = {r['rotation']:r for r in work if r['variant'] == candidate}
        assert set(left) == set(right)
        for metric in ['compact_total_ms','compact_median_ms','compact_max_ms','first_compact_ms',
                       'median_us','p99_us','max_us','req_s','intervention_ms','service_ms',
                       'charged_ms','peak_mib','host_used_after_mib','ping_us']:
            a = [left[i][metric] for i in sorted(left)]
            b = [right[i][metric] for i in sorted(left)]
            delta = [y-x for x,y in zip(a,b)]
            yield dict(scanner=base, metric=metric, original=median(a), projection=median(b),
                       paired=median(delta), smallest=min(delta), largest=max(delta),
                       negative=sum(d < 0 for d in delta), n=len(delta))


if __name__ == '__main__':
    rows = list(workers(Path(sys.argv[1])))
    if sys.argv[2:] == ['--pairs']:
        rows = list(pairs(rows))
    print(*rows[0],sep='\t')
    for row in rows:
        print(*map(summary['base']['display'],row.values()),sep='\t')
