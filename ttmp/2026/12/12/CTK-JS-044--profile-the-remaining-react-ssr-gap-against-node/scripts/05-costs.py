"""Callgrind 3.22 with uncompressed instruction positions, and perf script as in 04."""
from bisect import bisect_right
from collections import Counter
from hashlib import sha256
import json, re, subprocess
from pathlib import Path

s = Path(__file__).resolve().parent
w, out = s/'work', s.parent/'sources'
d = Path((w/'cost-dir').read_text().strip())
so = d/'program.so'
names = json.loads((d/'names.json').read_text())
labels, funcs = {}, {}
for line in subprocess.check_output(['nm', '-n', '-S', so], text=True).splitlines():
    x = line.split()
    if len(x) < 3:
        continue
    pc = int(x[0], 16)
    labels[x[-1]] = pc
    if m := re.fullmatch('__ctkw_f([0-9]+)', x[-1]):
        funcs[pc] = pc + int(x[1], 16), names[int(m[1])]
starts = sorted(funcs)
begin, end = labels['__ctkw_text_start'], labels['__ctkw_text_end']

def owner(pc):
    if begin <= pc < end:
        stop, name = funcs[starts[bisect_right(starts, pc)-1]]
        return name if pc < stop else '[stub]'
    return '[host]'

def table(name, fields, rows):
    with (out/name).open('w') as f:
        print(*fields.split(), sep='\t', file=f)
        for row in rows:
            print(*row, sep='\t', file=f)

# Normalize perf ASLR addresses. Test every mapping against the ELF symbol reported by perf.
mapping = set()
samples, cycles = Counter(), Counter()
for line in (w/'samples.txt').read_text().splitlines():
    count, addr, sym, path = line.split(maxsplit=3)
    name = '[host]'
    if path == '('+str(so)+')' and not sym.endswith('@plt'):
        name = owner(labels[sym])
        mapping.add((int(addr, 16), name))
    samples[name] += 1
    cycles[name] += int(count)
# Linux loads the ELF image on page boundaries. Check all the sampled IPs with one slide.
ip0, name0 = min(mapping)
slides = {ip0//4096*4096 - a for a in range(0, end, 4096)
          if owner(ip0%4096+a) == name0}
slides = {delta for delta in slides if all(owner(ip-delta)==n for ip,n in mapping)}
assert len(slides)==1, slides

flat, calls, edges, dynamic = Counter(), Counter(), Counter(), Counter()
host = Counter()
pending = None
for line in (d/'calls.cg').read_text().splitlines():
    if line.startswith('ob='):
        ours = line[3:] == str(so)
    elif line.startswith('fn='):
        symbol = line[3:]
    elif line.startswith('cfn='):
        callee = line[4:].split("'")[0]
    elif line.startswith('calls='):
        n, target = line[6:].split()
        pending = int(n), int(target, 16)
    elif line.startswith('0x'):
        pos, ir = line.split()
        pc, count = int(pos, 16), int(ir)
        caller = owner(pc) if ours else '[host]'
        if pending is not None:
            n, target = pending
            if ours:
                dest = owner(target)
                if dest == '[host]':
                    dest = '[host] '+callee
                elif callee != '(below main)':
                    assert labels.get(callee) == target, (callee,hex(target))
                pair = caller, dest
                calls[pair] += n
                edges[pair] += count
            pending = None
        else:
            flat[caller] += count
            if caller == '[host]':
                host[symbol] += count
            if ours:
                dynamic[pc] += count
    elif line.startswith('totals:'):
        total = int(line.split()[1])
assert sum(flat.values()) == total and pending is None and samples.keys() <= flat.keys()
table('host.tsv', 'symbol self_Ir', host.most_common())
table('edges.tsv', 'from to calls inclusive_Ir',
      ((*k, calls[k], v) for k,v in edges.most_common()))
hits, cost = Counter(), Counter()
for op in json.loads((d/'sites.json').read_text()):
    a = op['attrs']
    if a['calls']:
        k = op['site'], a['caller'], a['target']
        hits[k] += a['calls']
        cost[k] += a['inclusiveIr']
table('sites.tsv', 'site caller target calls inclusive_Ir',
      ((*k, hits[k], v) for k,v in cost.most_common()))

# rsp is the native stack pointer. rbp is allocatable. r15 is the linear memory base.
stack, linear, jumps, inst = Counter(), Counter(), Counter(), {}
dis = subprocess.check_output(['objdump', '-d', '--no-show-raw-insn', '-M', 'intel', so], text=True)
for line in dis.splitlines():
    m = re.match(r'\s*([0-9a-f]+):\s+(\S+)\s*(.*)', line)
    if not m:
        continue
    pc = int(m[1],16)
    if pc not in dynamic:
        continue
    op, args = m[2], m[3].split('#')[0].strip()
    inst[pc] = (op+' '+args).strip()
    f, n = owner(pc), dynamic[pc]
    if op != 'lea':
        if '[rsp' in args:
            stack[f] += n
        if '[r15' in args:
            linear[f] += n
    if op.startswith('j'):
        jumps[f] += n
assert not (dynamic.keys()-inst.keys()), list(dynamic.keys()-inst.keys())[:4]
table('self.tsv', 'function Ir pct_Ir samples period pct_period rsp_mem r15_mem jumps',
      ((f, n, round(n*100/total,3), samples[f], cycles[f], round(cycles[f]*100/sum(cycles.values()),3),
        stack[f], linear[f], jumps[f]) for f,n in flat.most_common()))
table('flush.tsv', 'pc self_Ir instruction',
      ((hex(pc),dynamic[pc],inst[pc]) for pc in sorted(inst) if owner(pc)=='flushSubtree#direct'))

def digest(x):
    return sha256(x).hexdigest()

def verify_text(binary, data):
    sections = subprocess.check_output(['readelf','-SW',binary],text=True)
    row = next(x.split() for x in sections.splitlines() if ' .text ' in x)
    i = row.index('.text')
    assert int(row[i+2],16) + len(data) == end and len(data) == int(row[i+4],16)
    assert len(data) >= end-begin

# Both binaries end the section at __ctkw_text_end.
code = (w/'local.text').read_bytes()
verify_text(so,code)
proof = dict(profiled_so=digest(so.read_bytes()), generated_text=digest(code[begin-end:]),
             start=hex(begin), end_exclusive=hex(end), bytes=end-begin,
             selections=json.loads((d/'selection.json').read_text()), total_Ir=total,
             samples=sum(samples.values()), period=sum(cycles.values()), rsp_mem=sum(stack.values()),
             r15_mem=sum(linear.values()), jumps=sum(jumps.values()), output=(w/'ctk.out').read_text().strip())
if (w/'baseline.so').exists():
    subprocess.run(['objcopy','-O','binary','--only-section=.text',w/'baseline.so',w/'base.text'],check=True)
    base = (w/'base.text').read_bytes()
    verify_text(w/'baseline.so',base)
    assert len(base)==len(code) and base[begin-end:]==code[begin-end:]
    proof['baseline_so'] = digest((w/'baseline.so').read_bytes())
    proof['different_bytes_before_start'] = sum(x!=y for x,y in zip(code,base))
(out/'proof.json').write_text(json.dumps(proof,indent=2)+'\n')
