# 14-jcc-branches.py — CTK-013: the backward conditional jumps (loop branches) of shared objects whose jump, or the
# macro-fused cmp/test/add/sub/and/inc/dec before it, crosses or ends on a 32-byte boundary: the condition of Intel's
# JCC erratum (Skylake to Coffee Lake), whose microcode fix keeps such code out of the decoded-uop cache.
#   python3 -I ttmp/.../scripts/14-jcc-branches.py A.so …
import re, subprocess, sys
FUSE = ('cmp', 'test', 'add', 'sub', 'and', 'inc', 'dec')
for so in sys.argv[1:]:
    lines = subprocess.run(['objdump', '-d', '--no-show-raw-insn', '-M', 'intel', so], capture_output=True, text=True).stdout.splitlines()
    ins = []
    for l in lines:
        m = re.match(r'\s*([0-9a-f]+):\s+(\S+)\s*(.*)', l)
        if m: ins.append((int(m.group(1), 16), m.group(2), m.group(3)))
    hit = []; total = 0
    for i, (a, op, arg) in enumerate(ins):
        if not op.startswith('j') or op == 'jmp': continue
        t = re.match(r'([0-9a-f]+) <', arg)
        if not t or int(t.group(1), 16) >= a: continue
        total += 1
        end = ins[i + 1][0] if i + 1 < len(ins) else a + 2      # first byte after the jump
        start = ins[i - 1][0] if i and ins[i - 1][1] in FUSE else a
        if start // 32 != (end - 1) // 32 or end % 32 == 0:
            hit.append(f'{start:x}-{end - 1:x}')
    print(f'{so.split("/")[-2]}/{so.split("/")[-1]}: {len(hit)} of {total} backward branches: {" ".join(hit)}')
