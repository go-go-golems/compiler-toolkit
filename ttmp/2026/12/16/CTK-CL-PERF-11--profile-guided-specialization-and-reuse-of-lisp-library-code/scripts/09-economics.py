"""Pair workers before estimating break-even operation counts.

Run only on archived rows. A projected crossing uses elapsed block time, not
the median request. Early/late columns check whether a constant per-request
charge is a useful model. Nothing here participates in the admission policy.
"""
from pathlib import Path
from statistics import median
import json
import runpy
import sys

here = Path(__file__).resolve().parent
reader = runpy.run_path(str(here/'06-read.py'))
requests = reader['common']['requests']


def crossing(start_ns, block_ns, n):
    # The first answer was computed before READY. Additional reports cost
    # block_ns/n relative to the matched bytecode service.
    if start_ns <= 0 and block_ns <= 0:
        return 'from launch', 1
    if start_ns > 0 and block_ns >= 0:
        return 'no recovery', '-'
    if start_ns > 0:
        step = -block_ns
        return 'first break-even answer', 1+(start_ns*n+step-1)//step
    return 'last break-even answer', 1+(-start_ns*n)//block_ns


def prefixes(first, candidate, baseline):
    # Only the complete block clock includes all client work. Bound each
    # partial elapsed time by charging anywhere from zero to that side's
    # total residual. Both endpoints have exact clocks.
    a, b = candidate['latency_ns'], baseline['latency_ns']
    extra_a, extra_b = candidate['elapsed_ns']-sum(a), baseline['elapsed_ns']-sum(b)
    assert min(extra_a, extra_b) >= 0
    bounds = [(first, first)]
    measured = first
    for left, right in zip(a, b, strict=True):
        measured += left-right
        bounds.append((measured-extra_b, measured+extra_a))
    last = first+candidate['elapsed_ns']-baseline['elapsed_ns']
    bounds[-1] = (last, last)
    possible = [i for i, (low, high) in enumerate(bounds, 1) if low < 0]
    certain = [i for i, (low, high) in enumerate(bounds, 1) if high < 0]
    return dict(first_possible=possible[0] if possible else '-',
                first_certain=certain[0] if certain else '-',
                last_certain=certain[-1] if certain else '-',
                faster_prefixes=len(certain), uncertain_prefixes=len(possible)-len(certain))


def pair(candidate, baseline):
    a, b = requests(candidate), requests(baseline)
    n = a['verified']
    assert b['verified'] == n
    start_ns = candidate['launch_to_ready_ns'] - baseline['launch_to_ready_ns']
    block_ns = a['elapsed_ns'] - b['elapsed_ns']
    forecast, answer = crossing(start_ns, block_ns, n)
    def counter(block, field):
        return (block['after']['native'][field] - block['before']['native'][field])/n
    def instructions(block):
        return (block['after']['instructions'] - block['before']['instructions'])/n
    def halves(block):
        sample = block['latency_ns']
        return median(sample[:n//2]), median(sample[n//2:])
    first_a, last_a = halves(a)
    first_b, last_b = halves(b)
    saving = instructions(b) - instructions(a)
    invocations = counter(a,'invocations') - counter(b,'invocations')
    return dict(study=candidate['study'], arm=candidate['arm'], rotation=candidate['rotation'],
                launch_delta_ms=start_ns/1e6, avg_report_delta_us=block_ns/n/1000,
                total_delta_ms=(start_ns+block_ns)/1e6, early_p50_delta_us=(first_a-first_b)/1000,
                late_p50_delta_us=(last_a-last_b)/1000, saved_vm=saving,
                vm_reduction_pct=100*saving/instructions(b), crossings=invocations,
                saved_per_invoke=saving/invocations if invocations else '-',
                services=counter(a,'regions')-counter(b,'regions'),
                words=sum(counter(a,k)-counter(b,k) for k in ('wordsIn','wordsOut')),
                forecast=forecast, answer_number=answer, **prefixes(start_ns, a, b))


def run(path):
    _, rows, _ = reader['audit']([json.loads(line) for line in path.read_text().splitlines()])
    controls = {(r['study'],r['rotation']):r for r in rows if r['arm']=='vm'}
    paired = [pair(r, controls[r['study'],r['rotation']]) for r in rows if r['arm']!='vm']
    reader['table'](path.with_suffix('.economics.tsv'), paired)
    arms = list(dict.fromkeys(r['arm'] for r in paired))
    selected = ['launch_delta_ms','avg_report_delta_us','total_delta_ms','early_p50_delta_us',
                'late_p50_delta_us','vm_reduction_pct','crossings','saved_per_invoke','words']
    print('arm', *selected, 'wins', 'pairs', sep='\t')
    for arm in arms:
        samples = [r for r in paired if r['arm']==arm]
        values = [median(r[key] for r in samples) if samples[0][key] != '-' else '-' for key in selected]
        print(arm, *(round(v, 3) if v != '-' else v for v in values),
              sum(r['total_delta_ms'] < 0 for r in samples), len(samples), sep='\t')


if __name__ == '__main__':
    run(Path(sys.argv[1]))
