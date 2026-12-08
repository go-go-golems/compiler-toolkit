// mir.ts — the backend's machine IR (MIR): what selection (select.js) makes and the allocator and the machine
// clean-ups change, as a toolkit IR.
// From: lab hir/tk/mir.js (GBRV-011).
//
// A machine function is blocks of instructions over numbered registers: virtual ones from 100 (machine.js V0), physical
// ones 0-31 where the calling convention fixes them, and after allocation only physical ones. Registers are not SSA
// values: a virtual register may be written more than once (the copies that leave a block, the allocator's spills).
// So an instruction defines no value; its registers, immediate, condition, branch target (a block's label), symbol and
// the rest are attributes, kept as they are. Branches are ordinary instructions, not terminators: a block may end in
// `bcc L1; j L2`, and after block layout it may fall through. The function's own fields (params, ret, tables, frame,
// spills, saved, ...) are fn.meta.mf; a block's fields other than its label and instructions (src, edgeTo) are
// fn.meta.blocks[label].
//
//   MIR             the toolkit IR
//   OPS, FIELDS     its ops and the instruction fields its attributes hold; attrOf(field) -> the attribute's name
//   emitInst(bld, m)   appends the book-shaped instruction m where the builder bld is
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, ValueOf, FnOf, OpSpec } from '@go-go-golems/compiler-toolkit';
import * as ISA from './isa.ts';
import type { MInst } from './isa.ts';

// every op the ISA encodes, and selection's pseudo-instructions (select.js's header) and what the allocator and the
// encoder add (jal, jalr, lui, auipc, ebreak)
const OPS = [
  ...Object.keys(ISA.LOAD),
  ...Object.keys(ISA.STORE),
  ...Object.keys(ISA.RTYPE),
  ...Object.keys(ISA.ITYPE),
  ...Object.keys(ISA.SHIFTI),
  ...Object.keys(ISA.BRANCH),
  ...['li', 'la', 'lahi', 'mv', 'pcopy', 'call', 'callr', 'ret', 'bcc', 'j', 'jr', 'jal', 'jalr', 'lui', 'auipc', 'ebreak'],
];
// every field an instruction may have besides its op (a survey in the lab found the same set on all three games at
// every stage)
/** an instruction's fields besides its op */
export type Field = Exclude<keyof MInst, 'op'>;
const FIELDS: readonly Field[] = ['rd', 'rs1', 'rs2', 'imm', 'cc', 'hint', 'target', 'targets', 'sym', 'symlo', 'nargs', 'moves', 'args'];
// fields whose names a toolkit value already has as members (a terminator's targets, every value's args): their
// attributes are named otherwise, and named back on the way out
const ATTR: Readonly<Partial<Record<Field, string>>> = { targets: 'jumpTargets', args: 'argsCopy' };
const attrOf = (f: Field) => ATTR[f] ?? f;

// the ops for the types: every op, no arguments, each field an attribute of any type (mclean.ts's `at` reads one with
// the type MInst gives it)
type MirAttrs = { [K in Exclude<Field, 'targets' | 'args'> | 'jumpTargets' | 'argsCopy']: 'any?' };
export type MirOps = { [K in ISA.MOp]: { args: 0; attrs: MirAttrs } };

const MIR = tk
  .ir('mir')
  .use(tk.fragment('machine-blocks').define<MirOps>((ir) => {
    ir.hasBlocks = true;
    const attrs = Object.fromEntries(FIELDS.map((k) => [attrOf(k), 'any?']));
    for (const op of [...new Set(OPS)]) ir.op(op, { args: 0, attrs, result: false, effect: 'other' } as OpSpec<{}>);
  }));

/** the MIR's values and functions */
export type MValue = ValueOf<typeof MIR>;
export type MFn = FnOf<typeof MIR>;

/** appends a book-shaped instruction where the builder is: its fields other than undefined ones as attributes, through
 *  the builder's method for its op (the builder's methods are the MIR's ops, by name) */
function emitInst(bld: AnyBuilder, m: { op: ISA.MOp } & { [K in Field]?: unknown }) {
  const a: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(m)) if (k !== 'op' && x !== undefined) a[attrOf(k as Field)] = x;
  (bld as unknown as Record<ISA.MOp, (attrs: Record<string, unknown>) => unknown>)[m.op](a);
}

export { MIR, OPS, FIELDS, attrOf, emitInst };
