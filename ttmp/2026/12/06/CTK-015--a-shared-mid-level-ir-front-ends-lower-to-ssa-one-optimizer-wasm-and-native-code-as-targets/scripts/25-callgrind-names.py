#!/usr/bin/env python3
# 25-callgrind-names.py — a callgrind profile of a ctk-c program's native module, by C function name (CTK-015 phase 4c):
# callgrind names the module's code by address (`???:0x…`); `nm` names it `__ctkw_f<index>`, and the program's .mid file
# maps each index to its C name (module.names.$map). Prints the top functions by instructions (inclusive of nothing:
# callgrind_annotate's self cost).
#
#   python3 -I 25-callgrind-names.py CALLGRIND.OUT MODULE.so MODULE.mid|MODULE.wasm [TOP]
# (a .wasm: the names of its name section, for clang's wasm32 modules on our backend)
import json
import re
import subprocess
import sys

out, so, mid = sys.argv[1:4]
top = int(sys.argv[4]) if len(sys.argv) > 4 else 25


def leb(b, i):
    r = s = 0
    while True:
        x = b[i]
        i += 1
        r |= (x & 0x7f) << s
        s += 7
        if x < 0x80:
            return r, i


def wasm_names(path):
    """function names from a Wasm binary's name section (subsection 1)"""
    b = open(path, 'rb').read()
    i, out = 8, {}
    while i < len(b):
        sid = b[i]
        n, i = leb(b, i + 1)
        end = i + n
        if sid == 0:
            ln, j = leb(b, i)
            if b[j:j + ln] == b'name':
                j += ln
                while j < end:
                    sub = b[j]
                    sn, j = leb(b, j + 1)
                    if sub == 1:
                        cnt, k = leb(b, j)
                        for _ in range(cnt):
                            idx, k = leb(b, k)
                            nl, k = leb(b, k)
                            out[str(idx)] = b[k:k + nl].decode('utf-8', 'replace')
                            k += nl
                    j += sn
        i = end
    return out


if mid.endswith('.wasm'):
    names = wasm_names(mid)
else:
    names = json.load(open(mid))['module']['names']['$map']
    if isinstance(names, list):
        names = {str(i): n for i, n in names if n is not None} if names and isinstance(names[0], list) else {str(i): n for i, n in enumerate(names)}
syms = []
for line in subprocess.run(['nm', '-n', so], capture_output=True, text=True, check=True).stdout.splitlines():
    p = line.split()
    if len(p) == 3 and p[1] in 'tT':
        syms.append((int(p[0], 16), p[2]))
syms.sort()


def name(addr):
    lo, hi = 0, len(syms) - 1
    best = None
    while lo <= hi:
        mid_ = (lo + hi) // 2
        if syms[mid_][0] <= addr:
            best = syms[mid_][1]
            lo = mid_ + 1
        else:
            hi = mid_ - 1
    if best is None:
        return hex(addr)
    m = re.fullmatch(r'__ctkw_f(\d+)', best)
    return f"{names.get(m.group(1), best)} ({best})" if m else best


ann = subprocess.run(['callgrind_annotate', '--threshold=100', out], capture_output=True, text=True, check=True).stdout
total = None
rows = []
for line in ann.splitlines():
    m = re.match(r'\s*([\d,]+)\s+\(\s*[\d.]+%\)\s+(.*)$', line)
    if not m:
        continue
    n = int(m.group(1).replace(',', ''))
    what = m.group(2)
    if 'PROGRAM TOTALS' in what:
        total = n
        continue
    a = re.match(r'\?\?\?:0x([0-9a-f]+) \[(.*)\]', what)
    rows.append((n, name(int(a.group(1), 16)) if a and a.group(2).endswith(so.split('/')[-1]) else what))
print(f'total {total:,}')
for n, w in rows[:top]:
    print(f'{n:>15,} {100 * n / total:5.1f}%  {w}')
