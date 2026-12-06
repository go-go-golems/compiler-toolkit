#!/usr/bin/env python3
# 22-prof-compare.py — the hot functions of each real-world workload in four builds (CTK-014): reads 20-rw.sh's
# callgrind_annotate outputs (WORK/prof/<workload>.<build>.txt; builds gcc, clang, ref, ctkc), and per workload prints
# the program totals and the functions ctk-c spends most in, with their instructions (Ir, exclusive) in every build and
# ctk-c's over the reference's. Names of our backend's functions (w.NAME, 21-prof-so.py) and of the native builds are
# matched by NAME. Functions of the runtime (libctkwasm.so: ctkw_*) and of the host are kept apart: they show what the
# module calls into (memory.copy, memory.fill, …).
#   python3 -I 22-prof-compare.py WORK [--top N] [--json OUT.json] [--md OUT.md]
import json, os, re, sys

args = sys.argv[1:]
def opt(k, d=None):
    if k in args:
        i = args.index(k); v = args[i + 1]; del args[i:i + 2]; return v
    return d
top, jout, mdout = int(opt('--top', '12')), opt('--json'), opt('--md')
work = args[0]
BUILDS = ['gcc', 'clang', 'ref', 'ctkc']
LINE = re.compile(r'^\s*([\d,]+)\s+\(\s*[\d.]+%\)\s+(.*)$')

def read(path):
    """the program total and the exclusive Ir per function: only the list under the `file:function` header"""
    total, fns, section = None, {}, None
    for line in open(path, errors='replace'):
        if 'file:function' in line: section = 'fns'; continue
        if section == 'fns' and not line.strip(): break
        m = LINE.match(line)
        if not m: continue
        ir, rest = int(m.group(1).replace(',', '')), m.group(2).strip()
        if rest.startswith('PROGRAM TOTALS'):
            total = ir; continue
        if section != 'fns': continue
        obj = ''
        mm = re.match(r'^(.*) \[(.*)\]?$', rest)
        if mm: rest, obj = mm.group(1), mm.group(2)
        fn = rest.split(':', 1)[1] if ':' in rest else rest
        fn = re.sub(r' \([\d,]+x\)$', '', fn)
        if fn.startswith('w.'): fn = fn[2:]
        if fn.startswith('ctkw_') or 'libctkwasm' in obj: key = f'[runtime] {fn}'
        elif fn.startswith('0x'): key = '[unknown] ' + fn
        elif 'libc.so' in obj or 'ld-linux' in obj: key = f'[libc] {fn}'
        elif 'ctkc-wasi' in obj: key = f'[host] {fn}'
        else: key = fn
        fns[key] = fns.get(key, 0) + ir
    return total, fns

out, md = {}, []
workloads = sorted({f.split('.')[0] for f in os.listdir(os.path.join(work, 'prof')) if f.endswith('.txt')})
for w in workloads:
    data = {b: read(os.path.join(work, 'prof', f'{w}.{b}.txt')) for b in BUILDS if os.path.exists(os.path.join(work, 'prof', f'{w}.{b}.txt'))}
    data = {b: v for b, v in data.items() if v[0]}  # a failed profile has no totals
    if 'ctkc' not in data or 'ref' not in data: continue
    totals = {b: data[b][0] for b in data}
    ct, rf = data['ctkc'][1], data['ref'][1]
    hot = sorted(ct, key=lambda f: -ct[f])[:top]
    rows = []
    for f in hot:
        r = {b: data[b][1].get(f) for b in data}
        r['function'] = f; r['share_ctkc'] = round(ct[f] / totals['ctkc'], 4)
        r['ctkc_over_ref'] = round(ct[f] / rf[f], 3) if rf.get(f) else None
        r['excess_share'] = round((ct[f] - (rf.get(f) or 0)) / (totals['ctkc'] - totals['ref']), 4) if totals['ctkc'] != totals['ref'] else None
        rows.append(r)
    out[w] = {'totals': totals, 'ratios': {b: round(totals[b] / totals['gcc'], 3) for b in data if 'gcc' in data}, 'ctkc_over_ref': round(totals['ctkc'] / totals['ref'], 3), 'hot': rows}
    md += [f'### {w}', '', 'Instructions (Ir), whole run: ' + ', '.join(f'{b} {totals[b]:,}' for b in data) + f'; ctk-c / ref = **{out[w]["ctkc_over_ref"]:.2f}**', '',
           '| function (ctk-c\'s hottest) | share of ctk-c | ' + ' | '.join(data) + ' | ctk-c / ref | share of the excess |', '|---|---:|' + '---:|' * (len(data) + 2)]
    for r in rows:
        md.append(f'| {r["function"]} | {r["share_ctkc"]:.1%} | ' + ' | '.join(f'{r[b]:,}' if r[b] else '–' for b in data) +
                  (f' | {r["ctkc_over_ref"]:.2f} |' if r['ctkc_over_ref'] is not None else ' | – |') + (f' {r["excess_share"]:.1%} |' if r['excess_share'] is not None else ' – |'))
    md.append('')
text = '\n'.join(md).replace('| None |', '| – |')
print(text)
if jout: json.dump(out, open(jout, 'w'), indent=1)
if mdout: open(mdout, 'w').write(text + '\n')
