"""Explore load payback and workload mix using the checked CL-022 rotation.

Read existing records only. Usage from anywhere: python3 01-payback.py [run.jsonl]
The CL-022 auditor checks every checksum and the original path counters first.
A changed optimizer needs its own mechanism checks before using this analysis.
"""
from contextlib import redirect_stdout
from math import ceil
from pathlib import Path
from statistics import median
import io
import runpy
import sys

ticket = Path(__file__).resolve().parents[1]
audit = ticket.parent / 'CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py'
if len(sys.argv) == 1:
    sys.argv.append(str(ticket / 'sources/r10529.jsonl'))
with redirect_stdout(io.StringIO()):
    rows = runpy.run_path(str(audit))
print('label,revision', *rows['identity'])
rounds, setup, timings = (rows[k] for k in ['rounds','setup','timings'])


def saving(i, case, size):
    vm, native = (timings[i,engine,case,size] for engine in ['vm','combined'])
    return vm['wall_us'] - native['wall_us']


# Two endpoints and the balanced mix are sensitivity controls, not estimated
# production traffic. Report each order to expose sign changes in the data.
def measure(i, case, size):
    return (saving(i, 'inline', size)+saving(i, 'numeric', size))/2 if case == 'balanced' else saving(i,case,size)


print('case\tsize\torders\tpositive\tload_only_crossover_calls_by_order\tmedian_if_positive')
for case, size in [*rows['cases'],('balanced',256)]:
    crossings, positive = [], []
    for i in rounds:
        saved = measure(i,case,size)
        extra = 1000*(setup[i,'combined']['load_ms']-setup[i,'vm']['load_ms'])
        assert extra > 0
        if saved <= 0:
            crossings.append('never')
        else:
            n = ceil(extra/saved)
            crossings.append(str(n))
            positive.append(n)
    print(case,size,len(rounds),len(positive),','.join(crossings),
          median(positive) if positive else '-',sep='\t')

print('order\tinline_saving_us\thelper_saving_us\tmin_inline_share_for_positive_steady_saving')
for i in rounds:
    a,b = saving(i,'inline',256),saving(i,'numeric',256)
    assert a > 0
    # f*a + (1-f)*b > 0. An entirely helpful pair needs no restriction.
    print(i,round(a,3),round(b,3),'any' if b>0 else '>'+format(-b/(a-b),'.4f'),sep='\t')
