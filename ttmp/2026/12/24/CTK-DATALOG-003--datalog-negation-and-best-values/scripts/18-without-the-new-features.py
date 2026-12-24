#!/usr/bin/env python3
"""Instructions per case, in two trees, for programs that use nothing of this ticket. They depend little on other work on
the machine, so they say what costs more. Times are for uu (04-timed.sh of CTK-LOGIC-002).
python3 <this file> ROOT_BEFORE ROOT_NOW [CASE...]"""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
here = os.path.splitext(os.path.abspath(__file__))[0] + '.ts'
P, Q, G = 'path, linear', 'path, two recursive goals', 'same generation'
cases = {f'first:{n}:{s}': (2, 6) for n in (Q, G, P) for s in ('indexed', 'delta')}
cases |= {f'batches:{P}:insertions': (4, 24), f'batches:{P}:removals': (2, 8), f'linear:{P}:open': (4, 24), f'linear:{P}:insertions': (4, 24),
          f'compile:{G}:program': (100, 600), f'compile:{G}:mid': (20, 120)}
def count(root, case, repeat):
    with tempfile.NamedTemporaryFile('r') as out:
        subprocess.run(['perf', 'stat', '-x,', '-e', 'instructions:u', '-o', out.name, 'node', '--conditions=ctk-source', '--stack-size=4000', here, root, case, str(repeat)], check=True)
        return int(next(l for l in out.read().splitlines() if 'instructions' in l).split(',')[0])
def each(root, case):
    few, many = cases[case]                                          # the difference leaves the start of the process out
    return min(count(root, case, many) for _ in range(2)) - min(count(root, case, few) for _ in range(2)), many - few
before, now = map(os.path.abspath, sys.argv[1:3])
print(f'{"million instructions each":46} {"before":>9} {"now":>9}')
for case in sys.argv[3:] or cases:
    with ThreadPoolExecutor(2) as pool: (a, n), (b, _) = pool.map(lambda r: each(r, case), (before, now))
    print(f'{case:46} {a / n / 1e6:9.2f} {b / n / 1e6:9.2f}  {100 * (b / a - 1):+6.1f} %', flush=True)
