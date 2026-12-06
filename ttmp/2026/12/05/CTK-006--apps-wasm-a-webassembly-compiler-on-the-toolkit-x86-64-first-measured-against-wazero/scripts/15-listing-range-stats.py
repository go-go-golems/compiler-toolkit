#!/usr/bin/env python3
"""15-listing-range-stats.py — counts over an address range of a listing printed by 12-rv32-image-disasm.py.

Written for the phase 5 vault report (CTK-006 diary 07), to check the before/after claims about loops: the number of
instructions in a range, and the places where an instruction reads the result of the load or the multiply right before
it (a load-use or mul-use pair: one stall cycle each on the P4, per the cycle model's cpu.loadUse = cpu.mulUse = 1). It
reads text only; it runs no compiler and no objdump.

Usage (run with python3 -I):
  python3 -I 15-listing-range-stats.py LISTING FIRST_ADDR LAST_ADDR

The addresses are hex, inclusive. Operands are parsed from objdump's `-M no-aliases` text, compressed forms included
(c.add rd,rs: rd is read and written).
"""
import re
import sys

LOADS = {'lb', 'lbu', 'lh', 'lhu', 'lw', 'c.lw', 'c.lwsp', 'flw', 'c.flw', 'c.flwsp'}
MULS = {'mul', 'mulh', 'mulhu', 'mulhsu'}
# compressed ops whose first operand is also a source
RMW = {'c.add', 'c.addi', 'c.and', 'c.andi', 'c.or', 'c.xor', 'c.sub', 'c.slli', 'c.srli', 'c.srai'}


def regs(args: str) -> list:
    return re.findall(r'\b(zero|ra|sp|gp|tp|t[0-6]|s[0-9]|s1[01]|a[0-7]|f[tsa][0-9]+)\b', args)


def main() -> None:
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    lo, hi = int(sys.argv[2], 16), int(sys.argv[3], 16)
    ins = []
    for line in open(sys.argv[1]):
        m = re.match(r'^([0-9a-f]{8}):\s+[0-9a-f]+\s+(\S+)\s*(.*)$', line)
        if m and lo <= int(m.group(1), 16) <= hi:
            ins.append((m.group(1), m.group(2), m.group(3).split('#')[0]))
    pairs = []
    for (a0, op0, args0), (a1, op1, args1) in zip(ins, ins[1:]):
        if op0 not in LOADS and op0 not in MULS:
            continue
        rd = regs(args0)[0]
        r1 = regs(args1)
        # sources: all registers except a destination that is only written
        is_store = op1.startswith('s') and op1 not in ('sub', 'sll', 'slli', 'srl', 'srli', 'sra', 'srai', 'slt', 'sltu', 'slti', 'sltiu') or op1.startswith('c.s')
        branch = op1.startswith('b') or op1 in ('c.beqz', 'c.bnez')
        srcs = r1 if (is_store or branch or op1 in RMW) else r1[1:]
        if rd in srcs:
            pairs.append(('load-use' if op0 in LOADS else 'mul-use', a0, f'{op0} {args0.strip()}', f'{op1} {args1.strip()}'))
    print(f'{len(ins)} instructions in 0x{lo:x}..0x{hi:x}; {sum(p[0] == "load-use" for p in pairs)} load-use, '
          f'{sum(p[0] == "mul-use" for p in pairs)} mul-use adjacent pairs')
    for kind, at, i0, i1 in pairs:
        print(f'  {kind} at {at}: {i0} ; {i1}')


if __name__ == '__main__':
    main()
