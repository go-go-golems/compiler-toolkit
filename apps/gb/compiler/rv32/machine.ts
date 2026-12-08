// machine.ts — the shape of a machine instruction as selection makes it, before registers are allocated: the first
// virtual register, what an instruction reads and writes, and where a block goes next. From the book's
// lib/hir/rv32/select.js (see NOTICE).
import { ARGS } from './isa.ts';
import type { MInst, Reg } from './isa.ts';

/** the registers an instruction reads and writes */
export interface UseDef { uses: Reg[]; defs: Reg[] }
/** a machine block in the book's shape: its label and instructions */
export interface MBlock { label: string; insts: MInst[] }

// virtual registers are numbered from V0; below are the 32 machine registers
export const V0 = 100;

// what a machine instruction reads and writes, among virtual registers and the fixed ones (each op has the fields
// it reads here: the `!`s)
export function useDef(m: MInst): UseDef {
  switch (m.op) {
    case 'li':
    case 'la':
    case 'lahi':
      return { uses: [], defs: [m.rd!] };
    case 'mv':
      return { uses: [m.rs1!], defs: [m.rd!] };
    case 'pcopy':
      return { uses: m.moves!.map((x) => x[1]), defs: m.moves!.map((x) => x[0]) };
    case 'call':
      return { uses: ARGS.slice(0, m.nargs), defs: [] };
    case 'callr':
      return { uses: [m.rs1!, ...ARGS.slice(0, m.nargs)], defs: [] };
    case 'bcc':
      return { uses: [m.rs1!, m.rs2!], defs: [] };
    case 'jr':
      return { uses: [m.rs1!], defs: [] };
    case 'j':
    case 'ret':
    case 'ebreak':
      return { uses: [], defs: [] };
  }
  if (m.op[0] === 's' && ['sb', 'sh', 'sw'].includes(m.op)) return { uses: [m.rs1!, m.rs2!], defs: [] };
  return {
    uses: [m.rs1!, ...(m.rs2 !== undefined ? [m.rs2] : [])],
    defs: [m.rd!],
  };
}

// the blocks a machine block may go to next
export function succOf(b: MBlock): string[] {
  const out: string[] = [];
  for (const m of b.insts) {
    if (m.op === 'bcc' || m.op === 'j') out.push(m.target!);
    if (m.op === 'jr') out.push(...m.targets!);
  }
  return [...new Set(out)];
}
