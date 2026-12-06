#!/usr/bin/env python3
# 44-size-table.py — the size decomposition of CTK-014 from 41-size-breakdown.ts's JSON (one file per module, named
# PROGRAM.BUILD.json with BUILD ctkc or ref) and the clang-native sizes of 27-code-size.sh (code-size.json, optional):
# per function, wasm bytes and locals of each producer, then our RV32 bytes by class, ctk-c's against the reference's,
# and the difference by class (which class the extra bytes are in).
#   python3 -I 44-size-table.py DIR [--code-size code-size.json] [--md OUT.md] [--json OUT.json]
import json, os, sys

args = sys.argv[1:]
def opt(k):
    if k in args:
        i = args.index(k); v = args[i + 1]; del args[i:i + 2]; return v
cs_path, md_out, js_out = opt('--code-size'), opt('--md'), opt('--json')
d = args[0]
CLASSES = ['frame-near', 'frame-far', 'cold', 'check', 'compute', 'memory', 'constants', 'moves', 'branches', 'jumps', 'calls', 'switch', 'dispatch', 'transitions']
mods = {}
for f in sorted(os.listdir(d)):
    if not f.endswith('.json') or f.count('.') != 2: continue
    prog, build, _ = f.split('.')
    j = json.load(open(os.path.join(d, f)))
    for fn in j['functions']: mods.setdefault((prog, fn['name']), {})[build] = fn
cs = json.load(open(cs_path)) if cs_path else {}
rv32clang = {}
for prog, fns in cs.items():
    for fn, v in fns.items():
        if v.get('rv32-clang'): rv32clang[fn] = v['rv32-clang']
out, md = [], []
md += ['| function | wasm ctk-c | wasm ref | locals ctk-c / ref | RV32 ctk-c | RV32 ref | clang rv32 | ctk-c / ref | ref / clang | spill+reload ctk-c / ref | frame ctk-c / ref |',
       '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for (prog, name), b in mods.items():
    if 'ctkc' not in b or 'ref' not in b: continue
    c, r = b['ctkc'], b['ref']
    cl = rv32clang.get(name)
    row = {'program': prog, 'function': name, 'wasm': {'ctkc': c['wasm']['bodyBytes'], 'ref': r['wasm']['bodyBytes']},
           'locals': {'ctkc': c['wasm']['locals'], 'ref': r['wasm']['locals']}, 'rv32': {'ctkc': c['rv32']['assembled'], 'ref': r['rv32']['assembled'], 'clang': cl},
           'spillReload': {'ctkc': c['mir']['spill'] + c['mir']['reload'], 'ref': r['mir']['spill'] + r['mir']['reload']},
           'frame': {'ctkc': c['mir']['frame'], 'ref': r['mir']['frame']},
           'bytes': {k: {'ctkc': c['rv32']['bytes'].get(k, 0), 'ref': r['rv32']['bytes'].get(k, 0)} for k in CLASSES},
           'tables': {'ctkc': c['rv32']['tableBytes'], 'ref': r['rv32']['tableBytes']}}
    out.append(row)
    f = lambda x: f'{x:,}' if isinstance(x, int) else ('' if x is None else str(x))
    md.append(f"| {name} | {f(row['wasm']['ctkc'])} | {f(row['wasm']['ref'])} | {row['locals']['ctkc']} / {row['locals']['ref']} | {f(row['rv32']['ctkc'])} | {f(row['rv32']['ref'])} | {f(cl)} | "
              f"{row['rv32']['ctkc'] / row['rv32']['ref']:.2f} | {'' if not cl else format(row['rv32']['ref'] / cl, '.2f')} | {f(row['spillReload']['ctkc'])} / {f(row['spillReload']['ref'])} | {row['frame']['ctkc']} / {row['frame']['ref']} |")
md += ['', 'RV32 bytes by class (ctk-c / reference); the last column is where ctk-c\'s extra bytes are:', '',
       '| function | ' + ' | '.join(CLASSES) + ' | jump tables |', '|---|' + '---:|' * (len(CLASSES) + 1)]
for row in out:
    md.append(f"| {row['function']} | " + ' | '.join(f"{row['bytes'][k]['ctkc']:,} / {row['bytes'][k]['ref']:,}" for k in CLASSES) + f" | {row['tables']['ctkc']:,} / {row['tables']['ref']:,} |")
text = '\n'.join(md)
print(text)
if md_out: open(md_out, 'w').write(text + '\n')
if js_out: json.dump(out, open(js_out, 'w'), indent=1)
