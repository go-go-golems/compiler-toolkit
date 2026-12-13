import { HELPERS, TRAP_MESSAGES } from '@go-go-golems/ctk-backend/rv32';
import type { CompiledRv32 } from '@go-go-golems/ctk-backend/rv32';
import type { CodeLine, OutputResult, ValueId } from '@go-go-golems/ctk-workbench';
import type { Value } from '@go-go-golems/compiler-toolkit';
import { printInst, registers } from '@go-go-golems/rv32';
import type { Inst, Line } from '@go-go-golems/rv32';

const meanings = new Map([
  ['__floatsidf', 'signed integer to double'],
  ['__adddf3', 'add two doubles'],
]);

// $0, $1, … are the printed operands. An address prints as `offset(base)`.
const SAYS: Record<string, string> = {
  li: '$0 = $1', mv: '$0 = $1', 'fmv.s': '$0 = $1', lui: '$0 = $1 << 12', lla: '$0 = the address of $1',
  add: '$0 = $1 + $2', addi: '$0 = $1 + $2', sub: '$0 = $1 − $2', neg: '$0 = −$1', not: '$0 = ~$1',
  and: '$0 = $1 & $2', andi: '$0 = $1 & $2', or: '$0 = $1 | $2', ori: '$0 = $1 | $2', xor: '$0 = $1 ^ $2', xori: '$0 = $1 ^ $2',
  sll: '$0 = $1 << $2', slli: '$0 = $1 << $2', srl: '$0 = $1 >>> $2', srli: '$0 = $1 >>> $2', sra: '$0 = $1 >> $2', srai: '$0 = $1 >> $2',
  slt: '$0 = 1 if $1 < $2, else 0', slti: '$0 = 1 if $1 < $2, else 0', sltu: '$0 = 1 if $1 < $2 unsigned, else 0', sltiu: '$0 = 1 if $1 < $2 unsigned, else 0',
  seqz: '$0 = 1 if $1 is 0, else 0', snez: '$0 = 1 if $1 is not 0, else 0', sltz: '$0 = 1 if $1 < 0, else 0', sgtz: '$0 = 1 if $1 > 0, else 0',
  mul: '$0 = $1 × $2', mulh: '$0 = the high word of $1 × $2', mulhu: '$0 = the high word of $1 × $2, unsigned', div: '$0 = $1 ÷ $2', divu: '$0 = $1 ÷ $2 unsigned',
  rem: '$0 = the remainder of $1 ÷ $2', remu: '$0 = the remainder of $1 ÷ $2, unsigned',
  lw: '$0 = the word at $1', lh: '$0 = the halfword at $1, sign-extended', lhu: '$0 = the halfword at $1', lb: '$0 = the byte at $1, sign-extended', lbu: '$0 = the byte at $1', flw: '$0 = the float at $1',
  sw: 'the word at $1 = $0', sh: 'the halfword at $1 = $0', sb: 'the byte at $1 = $0', fsw: 'the float at $1 = $0',
  beq: 'if $0 = $1, go to $2', bne: 'if $0 ≠ $1, go to $2', blt: 'if $0 < $1, go to $2', bge: 'if $0 ≥ $1, go to $2', bgt: 'if $0 > $1, go to $2', ble: 'if $0 ≤ $1, go to $2',
  bltu: 'if $0 < $1 unsigned, go to $2', bgeu: 'if $0 ≥ $1 unsigned, go to $2', bgtu: 'if $0 > $1 unsigned, go to $2', bleu: 'if $0 ≤ $1 unsigned, go to $2',
  beqz: 'if $0 is 0, go to $1', bnez: 'if $0 is not 0, go to $1', bltz: 'if $0 < 0, go to $1', bgez: 'if $0 ≥ 0, go to $1', bgtz: 'if $0 > 0, go to $1', blez: 'if $0 ≤ 0, go to $1',
  j: 'go to $0', jr: 'go to the address in $0', jalr: 'call the address in $0', call: 'call $0', tail: 'go to $0, which returns to our caller', ret: 'return to the caller',
  'fadd.s': '$0 = $1 + $2', 'fsub.s': '$0 = $1 − $2', 'fmul.s': '$0 = $1 × $2', 'fdiv.s': '$0 = $1 ÷ $2', 'fsqrt.s': '$0 = √$1', 'fneg.s': '$0 = −$1', 'fabs.s': '$0 = |$1|',
};
/** registers with a fixed meaning in the code this backend emits (abi.ts) */
const BASES: Record<string, string> = { sp: 'the frame', s9: 'the context', s11: 'memory' };

/** what an instruction does, or undefined for one that is not in the table */
export function explain(m: Inst): string | undefined {
  const says = SAYS[m.op];
  if (!says || (m.op === 'jalr' && m.rd !== undefined)) return;
  const ops = (printInst(m).split('\t')[1] ?? '').split(', ');
  return says.replace(/\$(\d)/g, (_, i: string) => {
    const at = /^(.+)\((\w+)\)$/.exec(ops[+i] ?? '');
    return at ? `${BASES[at[2]] ?? at[2]}${at[1] === '0' ? '' : at[1].startsWith('-') ? ` − ${at[1].slice(1)}` : ` + ${at[1]}`}` : ops[+i] ?? '';
  });
}

function comment(line: Line, names: Map<string, string>): string | undefined {
  const label = 'label' in line;
  const branch = label ? line.label : line.target;
  const trap = branch && /^trap(\d+)$/.exec(branch);
  if (trap) return (label ? 'trap · ' : 'trap if ') + TRAP_MESSAGES[Number(trap[1])];
  if (branch && /^mc\d+$/.test(branch)) return 'memory bounds check · slow path';
  if (label) return;
  if (line.op === 'ret') return 'return to caller';
  const sym = line.sym;
  if (!sym || (line.op !== 'call' && line.op !== 'tail')) return;
  const name = names.get(sym);
  if (name) return name;
  if (Object.hasOwn(HELPERS, sym)) {
    const helper = HELPERS[sym];
    return (meanings.get(sym) ?? helper.lib) + ' · ' + helper.params.join(', ') + ' → ' + helper.result;
  }
  return;
}

/** The functions to record, and the worker's identities: the C page loads the backends as a bundle of their own. */
export interface Recorded {
  traced: (fn: string) => boolean;
  identify: (v: Value<any>) => ValueId;
}

// emitModule appends funcs and stats together. printAs emits one row per Line
// after the function label. Use the assembler for offsets, never count bytes
// from pseudo-instructions (relaxation and compression change their sizes).
export function rv32Listing(r: CompiledRv32, index: OutputResult['index'], { traced, identify }: Recorded) {
  const symbols: NonNullable<OutputResult['symbols']> = Object.create(null);
  const notes: NonNullable<OutputResult['notes']> = Object.create(null);
  const code: Record<number, CodeLine> = Object.create(null);
  const names = new Map(r.funcs.map((f, i) => [f.name, r.stats[i].name]));
  r.funcs.forEach((fn, i) => {
    const { name, frame } = r.stats[i];
    const start = index[name];
    const address = r.assembled.symbols.get(fn.name);
    if (start === undefined || address === undefined) return;
    const offset = address - r.assembled.base;
    const end = start + 1 + fn.code.length;
    symbols[start] = { name, offset, end };
    notes[start] = { help: `${name} · code +0x${offset.toString(16)} · ${frame} B frame` };
    fn.code.forEach((line, k) => {
      const help = comment(line, names);
      if (help) notes[start + 1 + k] = { help };
      const made = traced(name) ? r.made?.get(line) : undefined;
      if (!made) return;
      const { reads, writes } = 'label' in line ? { reads: [], writes: [] } : registers(line);
      const does = 'label' in line ? undefined : explain(line);
      code[start + 1 + k] = {
        ...(made.value ? { values: [identify(made.value).id] } : {}), ...(made.part ? { part: made.part } : {}),
        ...(reads.length ? { reads } : {}), ...(writes.length ? { writes } : {}), ...(does ? { does } : {}),
      };
    });
  });
  return { symbols, notes, code };
}
