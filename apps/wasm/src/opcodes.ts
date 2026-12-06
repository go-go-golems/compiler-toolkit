// opcodes.ts — the instruction set: each opcode's mnemonic and the kind of its immediates (what the decoder reads),
// and the stack signature of every instruction whose types do not depend on its immediates (what the validator
// checks and the translator builds). The numeric instructions keep their spec names, which are also the names of the
// wasm IR's ops.

import type { NumType, ValType } from './module.ts';

/** what follows an opcode in the binary */
export type Imm =
  | 'none'
  | 'blocktype'
  | 'label'
  | 'br_table'
  | 'func'
  | 'call_indirect'
  | 'local'
  | 'global'
  | 'table'
  | 'memarg'
  | 'zero' // memory.size, memory.grow, memory.fill: a reserved zero byte (a memory index later)
  | 'i32'
  | 'i64'
  | 'f32'
  | 'f64'
  | 'select_t'
  | 'reftype'
  | 'memory.init'
  | 'data'
  | 'memory.copy'
  | 'table.init'
  | 'elem'
  | 'table.copy';

/** the proposal an opcode belongs to, if it is not Wasm 1.0 */
export type Proposal = 'signExtension' | 'saturatingFloatToInt' | 'bulkMemory' | 'referenceTypes';

export interface OpInfo {
  name: string;
  imm: Imm;
  proposal?: Proposal;
}

/** one-byte opcodes */
export const OPS: (OpInfo | undefined)[] = [];
/** 0xFC-prefixed opcodes, by their u32 sub-opcode */
export const FC_OPS: (OpInfo | undefined)[] = [];

const def = (code: number, name: string, imm: Imm = 'none', proposal?: Proposal) => {
  OPS[code] = { name, imm, proposal };
};
const fc = (code: number, name: string, imm: Imm, proposal: Proposal) => {
  FC_OPS[code] = { name, imm, proposal };
};

def(0x00, 'unreachable');
def(0x01, 'nop');
def(0x02, 'block', 'blocktype');
def(0x03, 'loop', 'blocktype');
def(0x04, 'if', 'blocktype');
def(0x05, 'else');
def(0x0b, 'end');
def(0x0c, 'br', 'label');
def(0x0d, 'br_if', 'label');
def(0x0e, 'br_table', 'br_table');
def(0x0f, 'return');
def(0x10, 'call', 'func');
def(0x11, 'call_indirect', 'call_indirect');
def(0x1a, 'drop');
def(0x1b, 'select');
def(0x1c, 'select', 'select_t', 'referenceTypes');
def(0x20, 'local.get', 'local');
def(0x21, 'local.set', 'local');
def(0x22, 'local.tee', 'local');
def(0x23, 'global.get', 'global');
def(0x24, 'global.set', 'global');
def(0x25, 'table.get', 'table', 'referenceTypes');
def(0x26, 'table.set', 'table', 'referenceTypes');

export const LOADS = [
  'i32.load', 'i64.load', 'f32.load', 'f64.load',
  'i32.load8_s', 'i32.load8_u', 'i32.load16_s', 'i32.load16_u',
  'i64.load8_s', 'i64.load8_u', 'i64.load16_s', 'i64.load16_u', 'i64.load32_s', 'i64.load32_u',
] as const;
export const STORES = [
  'i32.store', 'i64.store', 'f32.store', 'f64.store', 'i32.store8', 'i32.store16', 'i64.store8', 'i64.store16', 'i64.store32',
] as const;
LOADS.forEach((n, i) => def(0x28 + i, n, 'memarg'));
STORES.forEach((n, i) => def(0x36 + i, n, 'memarg'));
def(0x3f, 'memory.size', 'zero');
def(0x40, 'memory.grow', 'zero');
def(0x41, 'i32.const', 'i32');
def(0x42, 'i64.const', 'i64');
def(0x43, 'f32.const', 'f32');
def(0x44, 'f64.const', 'f64');

// the numeric instructions, in opcode order from 0x45
export const I32_TEST = ['i32.eqz'] as const;
export const I32_REL = ['i32.eq', 'i32.ne', 'i32.lt_s', 'i32.lt_u', 'i32.gt_s', 'i32.gt_u', 'i32.le_s', 'i32.le_u', 'i32.ge_s', 'i32.ge_u'] as const;
export const I64_TEST = ['i64.eqz'] as const;
export const I64_REL = ['i64.eq', 'i64.ne', 'i64.lt_s', 'i64.lt_u', 'i64.gt_s', 'i64.gt_u', 'i64.le_s', 'i64.le_u', 'i64.ge_s', 'i64.ge_u'] as const;
export const F32_REL = ['f32.eq', 'f32.ne', 'f32.lt', 'f32.gt', 'f32.le', 'f32.ge'] as const;
export const F64_REL = ['f64.eq', 'f64.ne', 'f64.lt', 'f64.gt', 'f64.le', 'f64.ge'] as const;
export const I32_UN = ['i32.clz', 'i32.ctz', 'i32.popcnt'] as const;
export const I32_BIN = [
  'i32.add', 'i32.sub', 'i32.mul', 'i32.div_s', 'i32.div_u', 'i32.rem_s', 'i32.rem_u',
  'i32.and', 'i32.or', 'i32.xor', 'i32.shl', 'i32.shr_s', 'i32.shr_u', 'i32.rotl', 'i32.rotr',
] as const;
export const I64_UN = ['i64.clz', 'i64.ctz', 'i64.popcnt'] as const;
export const I64_BIN = [
  'i64.add', 'i64.sub', 'i64.mul', 'i64.div_s', 'i64.div_u', 'i64.rem_s', 'i64.rem_u',
  'i64.and', 'i64.or', 'i64.xor', 'i64.shl', 'i64.shr_s', 'i64.shr_u', 'i64.rotl', 'i64.rotr',
] as const;
export const F32_UN = ['f32.abs', 'f32.neg', 'f32.ceil', 'f32.floor', 'f32.trunc', 'f32.nearest', 'f32.sqrt'] as const;
export const F32_BIN = ['f32.add', 'f32.sub', 'f32.mul', 'f32.div', 'f32.min', 'f32.max', 'f32.copysign'] as const;
export const F64_UN = ['f64.abs', 'f64.neg', 'f64.ceil', 'f64.floor', 'f64.trunc', 'f64.nearest', 'f64.sqrt'] as const;
export const F64_BIN = ['f64.add', 'f64.sub', 'f64.mul', 'f64.div', 'f64.min', 'f64.max', 'f64.copysign'] as const;
export const CONVERSIONS = [
  'i32.wrap_i64', 'i32.trunc_f32_s', 'i32.trunc_f32_u', 'i32.trunc_f64_s', 'i32.trunc_f64_u',
  'i64.extend_i32_s', 'i64.extend_i32_u', 'i64.trunc_f32_s', 'i64.trunc_f32_u', 'i64.trunc_f64_s', 'i64.trunc_f64_u',
  'f32.convert_i32_s', 'f32.convert_i32_u', 'f32.convert_i64_s', 'f32.convert_i64_u', 'f32.demote_f64',
  'f64.convert_i32_s', 'f64.convert_i32_u', 'f64.convert_i64_s', 'f64.convert_i64_u', 'f64.promote_f32',
  'i32.reinterpret_f32', 'i64.reinterpret_f64', 'f32.reinterpret_i32', 'f64.reinterpret_i64',
] as const;
export const SIGN_EXT = ['i32.extend8_s', 'i32.extend16_s', 'i64.extend8_s', 'i64.extend16_s', 'i64.extend32_s'] as const;
export const SAT_TRUNC = [
  'i32.trunc_sat_f32_s', 'i32.trunc_sat_f32_u', 'i32.trunc_sat_f64_s', 'i32.trunc_sat_f64_u',
  'i64.trunc_sat_f32_s', 'i64.trunc_sat_f32_u', 'i64.trunc_sat_f64_s', 'i64.trunc_sat_f64_u',
] as const;

[
  ...I32_TEST, ...I32_REL, ...I64_TEST, ...I64_REL, ...F32_REL, ...F64_REL,
  ...I32_UN, ...I32_BIN, ...I64_UN, ...I64_BIN, ...F32_UN, ...F32_BIN, ...F64_UN, ...F64_BIN, ...CONVERSIONS,
].forEach((n, i) => def(0x45 + i, n));
SIGN_EXT.forEach((n, i) => def(0xc0 + i, n, 'none', 'signExtension'));
def(0xd0, 'ref.null', 'reftype', 'referenceTypes');
def(0xd1, 'ref.is_null', 'none', 'referenceTypes');
def(0xd2, 'ref.func', 'func', 'referenceTypes');

SAT_TRUNC.forEach((n, i) => fc(i, n, 'none', 'saturatingFloatToInt'));
fc(8, 'memory.init', 'memory.init', 'bulkMemory');
fc(9, 'data.drop', 'data', 'bulkMemory');
fc(10, 'memory.copy', 'memory.copy', 'bulkMemory');
fc(11, 'memory.fill', 'zero', 'bulkMemory');
fc(12, 'table.init', 'table.init', 'bulkMemory');
fc(13, 'elem.drop', 'elem', 'bulkMemory');
fc(14, 'table.copy', 'table.copy', 'bulkMemory');
fc(15, 'table.grow', 'table', 'referenceTypes');
fc(16, 'table.size', 'table', 'referenceTypes');
fc(17, 'table.fill', 'table', 'referenceTypes');

// ------------------------------------------------------------------ signatures
export interface Sig {
  params: ValType[];
  results: ValType[];
}
/** the stack signature of each instruction whose types do not depend on its immediates */
export const SIGS: Map<string, Sig> = new Map();
const sig = (names: readonly string[], params: ValType[], results: ValType[]) => {
  for (const n of names) SIGS.set(n, { params, results });
};
/** the type a numeric mnemonic starts with: i32.add -> i32 */
export const typeOf = (name: string): NumType => name.slice(0, 3) as NumType;
for (const t of ['i32', 'i64', 'f32', 'f64'] as const) {
  const of = <N extends string>(xs: readonly N[]) => xs.filter(n => n.startsWith(t));
  sig(of([...I32_TEST, ...I64_TEST]), [t], ['i32']);
  sig(of([...I32_REL, ...I64_REL, ...F32_REL, ...F64_REL]), [t, t], ['i32']);
  sig(of([...I32_UN, ...I64_UN, ...F32_UN, ...F64_UN]), [t], [t]);
  sig(of([...I32_BIN, ...I64_BIN, ...F32_BIN, ...F64_BIN]), [t, t], [t]);
}
// conversions: the result type is the prefix, the operand type is the suffix's (i32.wrap_i64, f64.promote_f32, …)
for (const n of [...CONVERSIONS, ...SAT_TRUNC]) {
  const src = n.match(/_(i32|i64|f32|f64)(_[su])?$/)![1] as NumType;
  sig([n], [src], [typeOf(n)]);
}
sig(['i32.extend8_s', 'i32.extend16_s'], ['i32'], ['i32']);
sig(['i64.extend8_s', 'i64.extend16_s', 'i64.extend32_s'], ['i64'], ['i64']);
for (const n of LOADS) sig([n], ['i32'], [typeOf(n)]);
for (const n of STORES) sig([n], ['i32', typeOf(n)], []);
sig(['memory.size'], [], ['i32']);
sig(['memory.grow'], ['i32'], ['i32']);
sig(['memory.fill', 'memory.copy', 'memory.init'], ['i32', 'i32', 'i32'], []);
sig(['table.init', 'table.copy'], ['i32', 'i32', 'i32'], []);
sig(['data.drop', 'elem.drop', 'nop'], [], []);
sig(['i32.const'], [], ['i32']);
sig(['i64.const'], [], ['i64']);
sig(['f32.const'], [], ['f32']);
sig(['f64.const'], [], ['f64']);

/** the access width in bytes of a load or store, which bounds its alignment */
export function accessBytes(name: string): number {
  const m = name.match(/(load|store)(8|16|32)?/)!;
  if (m[2]) return Number(m[2]) / 8;
  return name.startsWith('i32') || name.startsWith('f32') ? 4 : 8;
}
