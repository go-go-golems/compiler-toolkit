#!/usr/bin/env python3
"""Instructions of the same work in the app and in variants of the prototype, for programs that never remove anything.
Instructions depend little on other work on the machine. Times are for uu (08-on-uu.sh).
From the repository root: python3 <this file> [VARIANT...]   (before is always the first; see 05-without-removals.ts)"""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
script = os.path.join(os.path.dirname(os.path.relpath(__file__)), '05-without-removals.ts')
cases = {'small': (200, 1000), 'linear': (1, 5), 'pairs': (1, 4), 'generation': (1, 5), 'both': (2, 10), 'distances': (1, 5), 'insertions': (60, 240), 'compile': (200, 1200)}
def count(variant, case, repeat):
    with tempfile.NamedTemporaryFile('r') as out:
        subprocess.run(['perf', 'stat', '-x,', '-e', 'instructions:u', '-o', out.name, 'node', '--expose-gc', '--conditions=ctk-source', script, variant, case, str(repeat)], check=True)
        return int(next(l for l in out.read().splitlines() if 'instructions' in l).split(',')[0])
def each(variant, case):
    few, many = cases[case]                                          # the difference leaves the start of the process out
    return (min(count(variant, case, many) for _ in range(3)) - min(count(variant, case, few) for _ in range(3))) / (many - few) / 1e6
variants = ['before'] + (sys.argv[1:] or ['now'])
print(f'{"million instructions each":26}' + ''.join(f'{v:>18}' for v in variants))
for case in os.environ.get('CASES', ' '.join(cases)).split():
    with ThreadPoolExecutor(3) as pool: found = list(pool.map(lambda v: each(v, case), variants))
    print(f'{case:26}' + f'{found[0]:18.2f}' + ''.join(f'{x:10.2f} {100 * (x / found[0] - 1):+5.1f} %' for x in found[1:]), flush=True)
