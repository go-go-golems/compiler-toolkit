#!/usr/bin/env python3
# 29-pass-summary.py — what LLVM -O2's passes did to the hot functions (CTK-014), from 25-captures.sh's trace-repl
# captures: for each ARCHIVE:FUNCTION, `trace-repl passes --by-pass` (wasm32-o2, middle end), the passes that changed
# the function, largest change first (instructions and blocks added or removed, calls inlined), and the function's
# size before and after the middle end. Loop passes are missing (trace-repl does not attribute loop-scoped prints).
#   python3 -I 29-pass-summary.py CAPTURES_DIR ARCHIVE:FUNCTION… [--top N] [--md OUT.md] [--json OUT.json]
import csv, io, json, os, subprocess, sys

args = sys.argv[1:]
def opt(k, d=None):
    if k in args:
        i = args.index(k); v = args[i + 1]; del args[i:i + 2]; return v
    return d
top, md_out, js_out = int(opt('--top', '10')), opt('--md'), opt('--json')
tr = os.environ.get('TRACE_REPL', os.path.expanduser('~/ctk-uu/bin/trace-repl'))
root = args[0]
md, res = [], {}
for spec in args[1:]:
    arch, fn = spec.split(':', 1)
    a = os.path.abspath(os.path.join(root, arch))
    run = lambda *x: subprocess.run([tr, *x, '-a', a, '--variant', 'wasm32-o2', '-f', fn, '--format', 'csv'], capture_output=True, text=True).stdout
    rows = [r for r in csv.DictReader(io.StringIO(run('passes', '--by-pass'))) if r['phase'] == 'middle' and int(r['changed']) > 0]
    rows.sort(key=lambda r: -(abs(int(r['dInstructions'])) + abs(int(r['dBlocks'])) + 5 * abs(int(r['dCalls']))))
    prints = list(csv.DictReader(io.StringIO(run('passes', '--all'))))
    mid = [p for p in prints if p.get('phase') == 'middle']
    size = {k: (mid[0].get(k), mid[-1].get(k)) for k in ('instructions', 'blocks', 'calls') if mid and k in mid[0]}
    res[spec] = {'size': size, 'passes': rows[:top]}
    md += [f'#### {fn} ({arch})', '', 'middle end, first print → last: ' + ', '.join(f'{k} {v[0]} → {v[1]}' for k, v in size.items()), '',
           '| pass | runs | changed | Δ instructions | Δ blocks | Δ calls | what changed |', '|---|---:|---:|---:|---:|---:|---|']
    md += [f"| {r['pass'][:40]} | {r['runs']} | {r['changed']} | {r['dInstructions']} | {r['dBlocks']} | {r['dCalls']} | {r['delta'][:110]} |" for r in rows[:top]]
    md.append('')
print('\n'.join(md))
if md_out: open(md_out, 'w').write('\n'.join(md) + '\n')
if js_out: json.dump(res, open(js_out, 'w'), indent=1)
