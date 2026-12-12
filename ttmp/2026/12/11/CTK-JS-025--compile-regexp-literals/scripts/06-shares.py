"""Read the uncompressed Callgrind edges from 05-count.sh, with Ir as the only event."""
from collections import Counter
import json, re, sys
from pathlib import Path

methods = ['RegExpPrototypeSplit', 'RegExpPrototypeReplace']
engine = ['RegExpExecRaw', 'RegExpCompile']
for base in sys.argv[1:]:
    prefix = str(Path(__file__).parent / 'work' / base)
    names = json.load(open(prefix+'.names'))
    costs, calls, nested = Counter(), Counter(), Counter()
    lines = iter(open(prefix+'.cg'))
    for line in lines:
        if line.startswith('totals:'):
            total = int(line.split()[1])
        if line.startswith("fn="):
            caller = re.sub(r"__ctkw_f(\d+)", lambda m: names[int(m[1])], line[3:].strip()).split("'")[0]
        if not line.startswith('cfn='):
            continue
        name, *stack = re.sub(r'__ctkw_f(\d+)', lambda m: names[int(m[1])], line[4:].strip()).split("'")
        n = int(next(lines).split()[0].split('=')[1])
        ir = int(next(lines).split()[1])
        calls[name] += n
        costs[name] += ir
        if caller in ("RegExpExecRaw", "RegExpExecRawWords") and name == "AllocateWords":
            costs["stack"] += ir
            calls["stack"] += n
        if name in engine + methods:
            for method in methods:
                if method in stack:
                    nested[method, name] += ir
                    break
    print(base, total)
    for name in engine + methods:
        sub = sum(nested[name, x] for x in engine + methods)
        cost = costs[name] - sub
        print(name, calls[name], 'inclusive', costs[name], 'net', cost, '%.3f%%' % (100*cost/total))
    print('nested', dict(nested))
    for name in ['StringPrototypeSplit', 'StringPrototypeReplace']:
        print('outer inclusive', name, calls[name], costs[name], '%.3f%%' % (100*costs[name]/total))
    for name in ['stack','RegExpMatchAt','RegExpExecRawWords','LiteralMatch1','LiteralMatch2']:
        if calls[name]:
            print('within matching',name,calls[name],costs[name],'%.3f%%' % (100*costs[name]/total))
