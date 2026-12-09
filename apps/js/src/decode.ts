// decode.ts — an instruction's bytes to its bytecode and operands, and back to V8's text. The table (bytecodes.ts) says
// which bytecode a first byte is and what operands follow; this file knows how operands are encoded and printed.
//
// Encoding (V8's src/interpreter/bytecode-decoder.cc and bytecode-operands.h):
//   - the prefix bytes `Wide` (0x00) and `ExtraWide` (0x01) make the next instruction's scalable operands 2 and 4 bytes
//     wide instead of 1; operands are little-endian;
//   - scalable operands: Idx, UImm and RegCount are unsigned; Imm and every register operand are signed;
//   - fixed operands: Flag8, IntrinsicId and NativeContextIndex are 1 byte, Flag16 and RuntimeId 2 bytes, unsigned.
// A register operand names a slot of the frame by a signed number (bytecode-register.h): -7 is r0, -8 is r1 and so on
// down; 2 is the receiver (`<this>`), 3 is the first argument a0, 4 is a1 and so on up; -1 is the frame's current
// context (`<context>`) and -2 the running function (`<closure>`).

import { BYTECODES } from './bytecodes.ts';
import type { BytecodeRow, Implicit, OperandType } from './bytecodes.ts';

export interface Instr {
  offset: number;
  /** its size in bytes, a prefix included */
  size: number;
  opcode: number;
  name: string;
  implicit: Implicit;
  /** the operand scale: 1, or 2 after Wide, 4 after ExtraWide */
  scale: 1 | 2 | 4;
  types: readonly OperandType[];
  operands: number[];
  /** the names V8 printed for operands that are ids (a runtime function, an intrinsic, a native context slot), by
   * operand index; set by the importer from the listing's text */
  symbols: (string | undefined)[];
}

const FIXED: Partial<Record<OperandType, number>> = { Flag8: 1, IntrinsicId: 1, NativeContextIndex: 1, Flag16: 2, RuntimeId: 2 };
const SIGNED = new Set<OperandType>(['Imm', 'Reg', 'RegList', 'RegPair', 'RegOut', 'RegOutList', 'RegOutPair', 'RegOutTriple']);
const REGISTER = new Set<OperandType>(['Reg', 'RegList', 'RegPair', 'RegOut', 'RegOutList', 'RegOutPair', 'RegOutTriple']);

export const isRegisterOperand = (t: OperandType): boolean => REGISTER.has(t);

export class DecodeError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'DecodeError';
  }
}

/** The instruction at `at` in `bytes`. */
export function decodeAt(bytes: ArrayLike<number>, at: number): Instr {
  let p = at;
  let scale: 1 | 2 | 4 = 1;
  if (bytes[p] === 0) (scale = 2), p++;
  else if (bytes[p] === 1) (scale = 4), p++;
  const opcode = bytes[p++];
  const row: BytecodeRow | undefined = BYTECODES[opcode];
  if (!row || row[0] === 'Illegal') throw new DecodeError(`offset ${at}: byte 0x${(opcode ?? 0).toString(16)} is not a bytecode`);
  const [name, implicit, ...types] = row;
  const operands: number[] = [];
  for (const t of types) {
    const n = FIXED[t] ?? scale;
    if (p + n > bytes.length) throw new DecodeError(`offset ${at}: ${name} runs past the end`);
    let x = 0;
    for (let k = n - 1; k >= 0; k--) x = x * 256 + bytes[p + k];
    if (SIGNED.has(t) && x >= 2 ** (8 * n - 1)) x -= 2 ** (8 * n);
    operands.push(x);
    p += n;
  }
  return { offset: at, size: p - at, opcode, name, implicit, scale, types, operands, symbols: [] };
}

/** All instructions of a function's bytecode, in order. */
export function decodeAll(bytes: ArrayLike<number>): Instr[] {
  const out: Instr[] = [];
  for (let at = 0; at < bytes.length; ) {
    const i = decodeAt(bytes, at);
    out.push(i);
    at += i.size;
  }
  return out;
}

// ---------------------------------------------------------------- registers
/** the frame's current context, and the running function, as register operands */
export const REG_CONTEXT = -1;
export const REG_CLOSURE = -2;
const REG_R0 = -7;
const REG_THIS = 2;

/** which register an operand names: a local `r`, a parameter `a` (0 is the receiver), or a frame slot */
export type RegRef = { kind: 'local'; index: number } | { kind: 'param'; index: number } | { kind: 'context' } | { kind: 'closure' };

export function regRef(operand: number): RegRef {
  if (operand <= REG_R0) return { kind: 'local', index: REG_R0 - operand };
  if (operand >= REG_THIS) return { kind: 'param', index: operand - REG_THIS };
  if (operand === REG_CONTEXT) return { kind: 'context' };
  if (operand === REG_CLOSURE) return { kind: 'closure' };
  throw new DecodeError(`register operand ${operand} names a frame slot bytecode does not use`);
}

/** a register's name as V8 prints it: r0, a0, <this>, <context>, <closure> */
export function regName(operand: number): string {
  const r = regRef(operand);
  switch (r.kind) {
    case 'local':
      return `r${r.index}`;
    case 'param':
      return r.index === 0 ? '<this>' : `a${r.index - 1}`;
    case 'context':
      return '<context>';
    case 'closure':
      return '<closure>';
  }
}

/** the operand `n` registers after `operand` (register lists and pairs count up: r3, r4, …) */
export const regAfter = (operand: number, n: number): number => (operand <= REG_R0 ? operand - n : operand + n);

// ---------------------------------------------------------------- text
/** The instruction as V8 prints it, without the `(0x… @ target)` V8 adds after a jump. */
export function printInstr(i: Instr): string {
  const parts: string[] = [];
  for (let k = 0; k < i.types.length; k++) {
    const t = i.types[k];
    const x = i.operands[k];
    switch (t) {
      case 'Idx':
      case 'UImm':
      case 'Imm':
        parts.push(`[${x}]`);
        break;
      case 'IntrinsicId':
      case 'RuntimeId':
      case 'NativeContextIndex':
        parts.push(`[${i.symbols[k] ?? `#${x}`}]`);
        break;
      case 'Flag8':
      case 'Flag16':
        parts.push(`#${x}`);
        break;
      case 'Reg':
      case 'RegOut':
        parts.push(regName(x));
        break;
      case 'RegPair':
      case 'RegOutPair':
        parts.push(`${regName(x)}-${regName(regAfter(x, 1))}`);
        break;
      case 'RegOutTriple':
        parts.push(`${regName(x)}-${regName(regAfter(x, 2))}`);
        break;
      case 'RegList':
      case 'RegOutList': {
        // the count is the next operand; V8 prints first-last, also for an empty list (r0-r-1 would be its text)
        const count = i.operands[k + 1];
        parts.push(`${regName(x)}-${count === 0 ? lastOfEmpty(x) : regName(regAfter(x, count - 1))}`);
        k++;
        break;
      }
      case 'RegCount':
        throw new DecodeError(`${i.name}: a register count without its list`);
    }
  }
  const suffix = i.scale === 2 ? '.Wide' : i.scale === 4 ? '.ExtraWide' : '';
  return `${i.name}${suffix}${parts.length ? ' ' + parts.join(', ') : ''}`;
}

/** V8's text for the last register of an empty list: the register before the first one */
function lastOfEmpty(first: number): string {
  const r = regRef(first);
  if (r.kind === 'local') return regName(first);
  return regName(first);
}

/**
 * The offset a jump of `distance` bytes from instruction `i` goes to. V8 measures it from the bytecode after the prefix
 * (BytecodeArrayIterator::GetAbsoluteOffset: the instruction's offset + the distance + the prefix's size), so a jump
 * with a Wide or ExtraWide prefix lands one byte further than its offset plus the distance.
 */
export const jumpBy = (i: Instr, distance: number): number => i.offset + (i.scale === 1 ? 0 : 1) + distance;

/** where a jump goes, for the bytecodes whose distance is their first operand (backward for JumpLoop); null for the
 * others, which take it from the constant pool (`…Constant`, SwitchOnSmiNoFeedback) or do not jump */
export function jumpTarget(i: Instr): number | null {
  if (i.name === 'JumpLoop') return jumpBy(i, -i.operands[0]);
  if (i.name.startsWith('Jump') && !i.name.endsWith('Constant')) return jumpBy(i, i.operands[0]);
  return null;
}
