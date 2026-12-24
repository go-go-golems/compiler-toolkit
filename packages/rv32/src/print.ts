// print.ts — the GNU as source of asm.ts's input, and a linker script, so that `as` + `ld` can make the same bytes
// (tools/gas-check.ts) and a person can read what the encoder was given.
//
//   printAs(funcs, { rvc }) -> source: each function in `.section .text.<name>`, opened by `.balign 4`; labels as
//                              `.L<fn>.<label>`; jump tables in `.section .rodata.<name>` as `.word`s
//   linkerScript(base, syms) -> `.text` at base: `*(.text .text.*)`, `. = ALIGN(4)`, `*(.rodata .rodata.*)`; the
//                              externals as absolute symbols
import { XNAMES, FNAMES, OPS, PSEUDO, RM_NAMES, type Inst } from './isa.ts';
import { isPie, printPie } from './pie.ts';
import type { Func, FuncTable, Label, Line } from './asm.ts';

const hex = (n: number) => '0x' + (n >>> 0).toString(16);
const FENCE_BITS = 'iorw';
const fenceSet = (b: number) => [...FENCE_BITS].filter((_, i) => b & (8 >> i)).join('');

/** One `as` line for `m`; `lbl` names a label of the current function. */
export function printInst(m: Inst, lbl: (l: string) => string = (l) => l): string {
  if (isPie(m.op)) return `${m.op} ${printPie(m.op, m.args ?? [])}`;
  const o = OPS[m.op];
  let syntax = PSEUDO[m.op] ?? o?.syntax;
  if (syntax === undefined) throw new Error(`print: unknown op ${m.op}`);
  if (m.op === 'jal' && m.rd === undefined) syntax = 'a';
  if (m.op === 'jalr' && m.rd === undefined) syntax = 's';
  if (m.op === 'fence' && m.imm === undefined) syntax = '';
  const x = (r: number | undefined) => XNAMES[(r ?? 0) & 31];
  const f = (r: number | undefined) => FNAMES[(r ?? 0) & 31];
  const k = (m.imm ?? 0) | 0;
  const symExpr = () => m.sym! + (k ? (k > 0 ? `+${k}` : `${k}`) : '');
  const imm = () => (m.reloc === 'lo' ? `%lo(${symExpr()})` : m.reloc === 'hi' ? `%hi(${symExpr()})` : String(k));
  const ops: string[] = [];
  for (let i = 0; i < syntax.length; i++) {
    const c = syntax[i];
    if (c === ',') continue;
    if (c === 'o' || c === 'q') {
      ops.push(`${imm()}(${x(m.rs1)})`);
      i += 3; // "(s)"
      continue;
    }
    switch (c) {
      case 'd': ops.push(x(m.rd)); break;
      case 's': ops.push(x(m.rs1)); break;
      case 't': ops.push(x(m.rs2)); break;
      case 'D': ops.push(f(m.rd)); break;
      case 'S': case 'U': ops.push(f(m.rs1)); break;
      case 'T': ops.push(f(m.rs2)); break;
      case 'R': ops.push(f(m.rs3)); break;
      case 'j': ops.push(imm()); break;
      case 'I': ops.push(String(k)); break;
      case '>': case 'Z': ops.push(String(k)); break;
      case 'u': ops.push(m.reloc === 'hi' ? imm() : String(k & 0xfffff)); break;
      case 'p': case 'a': ops.push(lbl(m.target!)); break;
      case 'c': ops.push(m.sym!); break;
      case 'B': ops.push(symExpr()); break;
      case 'E': ops.push(hex(m.csr ?? 0)); break;
      case 'm': if (m.rm !== undefined) ops.push(RM_NAMES[m.rm & 7]!); break;
      case 'P': ops.push(fenceSet(k >> 4)); break;
      case 'Q': ops.push(fenceSet(k & 15)); break;
      default: throw new Error(`print: syntax ${syntax}`);
    }
  }
  return ops.length ? `${m.op}\t${ops.join(', ')}` : m.op;
}

/** The registers among `m`'s operands, by the syntax it prints with. A call's implicit ones are not listed. */
export function registers(m: Inst): { reads: string[]; writes: string[] } {
  const reads: string[] = [];
  const writes: string[] = [];
  if (isPie(m.op)) return { reads, writes };
  let syntax = PSEUDO[m.op] ?? OPS[m.op]?.syntax ?? '';
  if (m.op === 'jal' && m.rd === undefined) syntax = 'a';
  if (m.op === 'jalr' && m.rd === undefined) syntax = 's';
  for (const c of syntax) {
    if (c === 'd') writes.push(XNAMES[(m.rd ?? 0) & 31]!);
    else if (c === 'D') writes.push(FNAMES[(m.rd ?? 0) & 31]!);
    else if (c === 's') reads.push(XNAMES[(m.rs1 ?? 0) & 31]!);
    else if (c === 't') reads.push(XNAMES[(m.rs2 ?? 0) & 31]!);
    else if (c === 'S') reads.push(FNAMES[(m.rs1 ?? 0) & 31]!);
    else if (c === 'T') reads.push(FNAMES[(m.rs2 ?? 0) & 31]!);
    else if (c === 'R') reads.push(FNAMES[(m.rs3 ?? 0) & 31]!);
  }
  return { reads: [...new Set(reads)], writes };
}

const isLabel = (l: Line): l is Label => (l as Label).label !== undefined && (l as Inst).op === undefined;

/** The `as` source of `funcs`; `tables`: tables of functions (asm.ts AsmOptions). */
export function printAs(funcs: readonly Func[], { rvc = true, tables = [] }: { rvc?: boolean; tables?: readonly FuncTable[] } = {}): string {
  const out: string[] = [rvc ? '\t.option rvc' : '\t.option norvc', rvc ? '\t.option relax' : '\t.option norelax'];
  for (const fn of funcs) {
    const lbl = (l: string) => `.L${fn.name}.${l}`;
    out.push(`\t.section .text.${fn.name},"ax",@progbits`, '\t.balign 4', `\t.globl ${fn.name}`, `\t.type ${fn.name}, @function`, `${fn.name}:`);
    for (const line of fn.code) out.push(isLabel(line) ? `${lbl(line.label)}:` : '\t' + printInst(line, lbl));
    out.push(`\t.size ${fn.name}, .-${fn.name}`);
    for (const t of fn.tables ?? []) {
      out.push(`\t.section .rodata.${t.name},"a",@progbits`, '\t.balign 4', `\t.globl ${t.name}`, `${t.name}:`);
      for (const l of t.labels) out.push(`\t.word ${lbl(l)}`);
    }
  }
  for (const t of tables) {
    out.push(`\t.section .rodata.${t.name},"a",@progbits`, '\t.balign 4', `\t.globl ${t.name}`, `${t.name}:`);
    for (const f of t.funcs) out.push(`\t.word ${f}`);
  }
  return out.join('\n') + '\n';
}

/** The linker script for `printAs`'s object at `base`, with the externals in `syms` as absolute symbols. */
export function linkerScript(base: number, syms: Record<string, number> = {}): string {
  return (
    `SECTIONS {\n  . = ${hex(base)};\n  .text : { *(.text .text.*) . = ALIGN(4); *(.rodata .rodata.*) }\n` +
    `  /DISCARD/ : { *(.riscv.attributes) *(.comment) }\n}\n` +
    Object.entries(syms).map(([n, a]) => `${n} = ${hex(a)};\n`).join('')
  );
}
