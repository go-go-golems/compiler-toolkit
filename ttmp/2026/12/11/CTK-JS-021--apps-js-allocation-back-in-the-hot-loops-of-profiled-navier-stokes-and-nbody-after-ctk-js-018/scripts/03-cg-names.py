# 03-cg-names.py CG.OUT NAMES.json [TOP]: callgrind_annotate's top functions (self), __ctkw_f<i> named by the module's names
import json, re, subprocess, sys
out, names = sys.argv[1], json.load(open(sys.argv[2]))
top = int(sys.argv[3]) if len(sys.argv) > 3 else 12
txt = subprocess.run(['callgrind_annotate', out], capture_output=True, text=True).stdout
n = 0
for line in txt.splitlines():
    m = re.match(r'\s*([\d,]+) \([^)]*\)\s+(?:\S+:)?(\S+)', line)
    if not m or n >= top: continue
    fn = m.group(2)
    f = re.match(r'__ctkw_f(\d+)$', fn)
    if f: fn = names[int(f.group(1))] if int(f.group(1)) < len(names) else fn
    print(f'{m.group(1):>16} {fn}'); n += 1
