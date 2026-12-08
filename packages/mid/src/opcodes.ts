// opcodes.ts — the instruction set: each opcode's mnemonic and the kind of its immediates (what the decoder reads),
// and the stack signature of every instruction whose types do not depend on its immediates (what the validator
// checks and the translator builds). The numeric instructions keep their spec names, which are also the names of the
// mid's ops.

import type { NumType, ValType } from './module.ts';
import { LANES, LANE_TYPE, SIMD_BINARY, SIMD_COMPARE, SIMD_SHIFT, SIMD_TEST, SIMD_UNARY, isShape, laneBytes } from './simd.ts';
import type { Shape } from './simd.ts';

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
  | 'tag' // throw: a tag index
  | 'try_table' // try_table: a block type, then the catch clauses, then the body
  | 'memory.init'
  | 'data'
  | 'memory.copy'
  | 'table.init'
  | 'elem'
  | 'table.copy'
  | 'v128' // v128.const: 16 bytes
  | 'shuffle' // i8x16.shuffle: 16 lane indices, a byte each
  | 'lane' // extract_lane, replace_lane: a lane index, one byte
  | 'memarg_lane'; // load_lane, store_lane: a memarg, then a lane index

/** the proposal an opcode belongs to, if it is not Wasm 1.0 */
export type Proposal = 'signExtension' | 'saturatingFloatToInt' | 'bulkMemory' | 'referenceTypes' | 'simd' | 'exceptionHandling' | 'tailCall';

export interface OpInfo {
  name: string;
  imm: Imm;
  proposal?: Proposal;
}

/** one-byte opcodes */
export const OPS: (OpInfo | undefined)[] = [];
/** 0xFC-prefixed opcodes, by their u32 sub-opcode */
export const FC_OPS: (OpInfo | undefined)[] = [];
/** 0xFD-prefixed opcodes (SIMD), by their u32 sub-opcode */
export const FD_OPS: (OpInfo | undefined)[] = [];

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
def(0x12, 'return_call', 'func', 'tailCall');
def(0x13, 'return_call_indirect', 'call_indirect', 'tailCall');
// exception handling (3.0)
def(0x08, 'throw', 'tag', 'exceptionHandling');
// the legacy (pre-3.0) form, which clang 18 emits for setjmp/longjmp: try, catch, catch_all, rethrow, delegate
def(0x06, 'try', 'blocktype', 'exceptionHandling');
def(0x07, 'catch', 'tag', 'exceptionHandling');
def(0x09, 'rethrow', 'label', 'exceptionHandling');
def(0x18, 'delegate', 'label', 'exceptionHandling');
def(0x19, 'catch_all', 'none', 'exceptionHandling');
def(0x0a, 'throw_ref', 'none', 'exceptionHandling');
def(0x1f, 'try_table', 'try_table', 'exceptionHandling');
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

// ------------------------------------------------------------------ SIMD (the 0xFD prefix)
// The opcodes in order of their sub-opcode, from 0x00; '' is a gap (unassigned or a removed proposal opcode).
// prettier-ignore
const FD_NAMES: string[] = [
  // 0x00
  'v128.load', 'v128.load8x8_s', 'v128.load8x8_u', 'v128.load16x4_s', 'v128.load16x4_u', 'v128.load32x2_s', 'v128.load32x2_u',
  'v128.load8_splat', 'v128.load16_splat', 'v128.load32_splat', 'v128.load64_splat', 'v128.store', 'v128.const',
  'i8x16.shuffle', 'i8x16.swizzle', 'i8x16.splat',
  // 0x10
  'i16x8.splat', 'i32x4.splat', 'i64x2.splat', 'f32x4.splat', 'f64x2.splat',
  'i8x16.extract_lane_s', 'i8x16.extract_lane_u', 'i8x16.replace_lane', 'i16x8.extract_lane_s', 'i16x8.extract_lane_u',
  'i16x8.replace_lane', 'i32x4.extract_lane', 'i32x4.replace_lane', 'i64x2.extract_lane', 'i64x2.replace_lane',
  'f32x4.extract_lane',
  // 0x20
  'f32x4.replace_lane', 'f64x2.extract_lane', 'f64x2.replace_lane',
  'i8x16.eq', 'i8x16.ne', 'i8x16.lt_s', 'i8x16.lt_u', 'i8x16.gt_s', 'i8x16.gt_u', 'i8x16.le_s', 'i8x16.le_u', 'i8x16.ge_s', 'i8x16.ge_u',
  'i16x8.eq', 'i16x8.ne', 'i16x8.lt_s',
  // 0x30
  'i16x8.lt_u', 'i16x8.gt_s', 'i16x8.gt_u', 'i16x8.le_s', 'i16x8.le_u', 'i16x8.ge_s', 'i16x8.ge_u',
  'i32x4.eq', 'i32x4.ne', 'i32x4.lt_s', 'i32x4.lt_u', 'i32x4.gt_s', 'i32x4.gt_u', 'i32x4.le_s', 'i32x4.le_u', 'i32x4.ge_s',
  // 0x40
  'i32x4.ge_u', 'f32x4.eq', 'f32x4.ne', 'f32x4.lt', 'f32x4.gt', 'f32x4.le', 'f32x4.ge',
  'f64x2.eq', 'f64x2.ne', 'f64x2.lt', 'f64x2.gt', 'f64x2.le', 'f64x2.ge',
  'v128.not', 'v128.and', 'v128.andnot',
  // 0x50
  'v128.or', 'v128.xor', 'v128.bitselect', 'v128.any_true',
  'v128.load8_lane', 'v128.load16_lane', 'v128.load32_lane', 'v128.load64_lane',
  'v128.store8_lane', 'v128.store16_lane', 'v128.store32_lane', 'v128.store64_lane',
  'v128.load32_zero', 'v128.load64_zero', 'f32x4.demote_f64x2_zero', 'f64x2.promote_low_f32x4',
  // 0x60
  'i8x16.abs', 'i8x16.neg', 'i8x16.popcnt', 'i8x16.all_true', 'i8x16.bitmask', 'i8x16.narrow_i16x8_s', 'i8x16.narrow_i16x8_u',
  'f32x4.ceil', 'f32x4.floor', 'f32x4.trunc', 'f32x4.nearest', 'i8x16.shl', 'i8x16.shr_s', 'i8x16.shr_u', 'i8x16.add',
  'i8x16.add_sat_s',
  // 0x70
  'i8x16.add_sat_u', 'i8x16.sub', 'i8x16.sub_sat_s', 'i8x16.sub_sat_u', 'f64x2.ceil', 'f64x2.floor',
  'i8x16.min_s', 'i8x16.min_u', 'i8x16.max_s', 'i8x16.max_u', 'f64x2.trunc', 'i8x16.avgr_u',
  'i16x8.extadd_pairwise_i8x16_s', 'i16x8.extadd_pairwise_i8x16_u', 'i32x4.extadd_pairwise_i16x8_s', 'i32x4.extadd_pairwise_i16x8_u',
  // 0x80
  'i16x8.abs', 'i16x8.neg', 'i16x8.q15mulr_sat_s', 'i16x8.all_true', 'i16x8.bitmask', 'i16x8.narrow_i32x4_s', 'i16x8.narrow_i32x4_u',
  'i16x8.extend_low_i8x16_s', 'i16x8.extend_high_i8x16_s', 'i16x8.extend_low_i8x16_u', 'i16x8.extend_high_i8x16_u',
  'i16x8.shl', 'i16x8.shr_s', 'i16x8.shr_u', 'i16x8.add', 'i16x8.add_sat_s',
  // 0x90
  'i16x8.add_sat_u', 'i16x8.sub', 'i16x8.sub_sat_s', 'i16x8.sub_sat_u', 'f64x2.nearest', 'i16x8.mul',
  'i16x8.min_s', 'i16x8.min_u', 'i16x8.max_s', 'i16x8.max_u', '', 'i16x8.avgr_u',
  'i16x8.extmul_low_i8x16_s', 'i16x8.extmul_high_i8x16_s', 'i16x8.extmul_low_i8x16_u', 'i16x8.extmul_high_i8x16_u',
  // 0xa0
  'i32x4.abs', 'i32x4.neg', '', 'i32x4.all_true', 'i32x4.bitmask', '', '',
  'i32x4.extend_low_i16x8_s', 'i32x4.extend_high_i16x8_s', 'i32x4.extend_low_i16x8_u', 'i32x4.extend_high_i16x8_u',
  'i32x4.shl', 'i32x4.shr_s', 'i32x4.shr_u', 'i32x4.add', '',
  // 0xb0
  '', 'i32x4.sub', '', '', '', 'i32x4.mul', 'i32x4.min_s', 'i32x4.min_u', 'i32x4.max_s', 'i32x4.max_u', 'i32x4.dot_i16x8_s', '',
  'i32x4.extmul_low_i16x8_s', 'i32x4.extmul_high_i16x8_s', 'i32x4.extmul_low_i16x8_u', 'i32x4.extmul_high_i16x8_u',
  // 0xc0
  'i64x2.abs', 'i64x2.neg', '', 'i64x2.all_true', 'i64x2.bitmask', '', '',
  'i64x2.extend_low_i32x4_s', 'i64x2.extend_high_i32x4_s', 'i64x2.extend_low_i32x4_u', 'i64x2.extend_high_i32x4_u',
  'i64x2.shl', 'i64x2.shr_s', 'i64x2.shr_u', 'i64x2.add', '',
  // 0xd0
  '', 'i64x2.sub', '', '', '', 'i64x2.mul', 'i64x2.eq', 'i64x2.ne', 'i64x2.lt_s', 'i64x2.gt_s', 'i64x2.le_s', 'i64x2.ge_s',
  'i64x2.extmul_low_i32x4_s', 'i64x2.extmul_high_i32x4_s', 'i64x2.extmul_low_i32x4_u', 'i64x2.extmul_high_i32x4_u',
  // 0xe0
  'f32x4.abs', 'f32x4.neg', '', 'f32x4.sqrt', 'f32x4.add', 'f32x4.sub', 'f32x4.mul', 'f32x4.div', 'f32x4.min', 'f32x4.max',
  'f32x4.pmin', 'f32x4.pmax', 'f64x2.abs', 'f64x2.neg', '', 'f64x2.sqrt',
  // 0xf0
  'f64x2.add', 'f64x2.sub', 'f64x2.mul', 'f64x2.div', 'f64x2.min', 'f64x2.max', 'f64x2.pmin', 'f64x2.pmax',
  'i32x4.trunc_sat_f32x4_s', 'i32x4.trunc_sat_f32x4_u', 'f32x4.convert_i32x4_s', 'f32x4.convert_i32x4_u',
  'i32x4.trunc_sat_f64x2_s_zero', 'i32x4.trunc_sat_f64x2_u_zero', 'f64x2.convert_low_i32x4_s', 'f64x2.convert_low_i32x4_u',
];

/**
 * A SIMD instruction as mid has it: the op kind (ir.ts) and the attributes that the instruction itself fixes;
 * the translator adds the immediates (offset and align, lane, lanes, value). `lanes` is the number of lanes a lane
 * index selects from (extract_lane, replace_lane, load_lane, store_lane), `bytes` the access width of a load or
 * store. See the reference document "SIMD in the IR" (CTK-009) for the families.
 */
export interface SimdInstr {
  kind: string;
  attrs: Record<string, string | boolean>;
  lanes?: number;
  bytes?: number;
}
/** every SIMD instruction, by name */
export const SIMD: Map<string, SimdInstr> = new Map();

/** the IR op kinds of the lane-wise families, with their semantics tables (simd.ts) and stack signatures */
const FAMILIES: [kind: string, table: Record<string, unknown>, params: ValType[], results: ValType[]][] = [
  ['v128.unop', SIMD_UNARY, ['v128'], ['v128']],
  ['v128.binop', SIMD_BINARY, ['v128', 'v128'], ['v128']],
  ['v128.compare', SIMD_COMPARE, ['v128', 'v128'], ['v128']],
  ['v128.shift', SIMD_SHIFT, ['v128', 'i32'], ['v128']],
  ['v128.test', SIMD_TEST, ['v128'], ['i32']],
];
/** the lane shape of a memory instruction's width in bits: 8 → i8x16 */
const SHAPE_OF_BITS: Record<string, Shape> = { 8: 'i8x16', 16: 'i16x8', 32: 'i32x4', 64: 'i64x2' };

FD_NAMES.forEach((name, code) => {
  if (!name) return;
  let m: RegExpMatchArray | null;
  const add = (kind: string, attrs: SimdInstr['attrs'], params: ValType[], results: ValType[], imm: Imm, extra: Partial<SimdInstr> = {}) => {
    FD_OPS[code] = { name, imm, proposal: 'simd' };
    SIMD.set(name, { kind, attrs, ...extra });
    SIGS.set(name, { params, results });
  };
  if (name === 'v128.load') add('v128.load', {}, ['i32'], ['v128'], 'memarg', { bytes: 16 });
  else if (name === 'v128.store') add('v128.store', {}, ['i32', 'v128'], [], 'memarg', { bytes: 16 });
  else if ((m = name.match(/^v128\.load(8|16|32)x(8|4|2)_([su])$/))) {
    // 8 bytes of narrow lanes, each extended: load8x8 gives i16x8
    const shape = SHAPE_OF_BITS[Number(m[1]) * 2];
    add('v128.load_extend', { shape, signed: m[3] === 's' }, ['i32'], ['v128'], 'memarg', { bytes: 8 });
  } else if ((m = name.match(/^v128\.(load|store)(8|16|32|64)_(splat|zero|lane)$/))) {
    const shape = SHAPE_OF_BITS[m[2]];
    const bytes = laneBytes(shape);
    if (m[3] === 'lane') {
      if (m[1] === 'load') add('v128.load_lane', { shape }, ['i32', 'v128'], ['v128'], 'memarg_lane', { bytes, lanes: LANES[shape] });
      else add('v128.store_lane', { shape }, ['i32', 'v128'], [], 'memarg_lane', { bytes, lanes: LANES[shape] });
    } else add(`v128.load_${m[3]}`, { shape }, ['i32'], ['v128'], 'memarg', { bytes });
  } else if (name === 'v128.const') add('v128.const', {}, [], ['v128'], 'v128');
  else if (name === 'i8x16.shuffle') add('v128.shuffle', {}, ['v128', 'v128'], ['v128'], 'shuffle');
  else if (name === 'v128.bitselect') add('v128.bitselect', {}, ['v128', 'v128', 'v128'], ['v128'], 'none');
  else if ((m = name.match(/^(\w+)\.(splat|extract_lane|replace_lane)(_[su])?$/)) && isShape(m[1])) {
    const shape = m[1],
      t = LANE_TYPE[shape];
    if (m[2] === 'splat') add('v128.splat', { shape }, [t], ['v128'], 'none');
    else if (m[2] === 'replace_lane') add('v128.replace_lane', { shape }, ['v128', t], ['v128'], 'lane', { lanes: LANES[shape] });
    else {
      const attrs: SimdInstr['attrs'] = m[3] ? { shape, signed: m[3] === '_s' } : { shape };
      add('v128.extract_lane', attrs, ['v128'], [t], 'lane', { lanes: LANES[shape] });
    }
  } else {
    const fam = FAMILIES.find(([, table]) => Object.prototype.hasOwnProperty.call(table, name));
    if (!fam) throw new Error(`opcodes: no IR family for ${name}`);
    const dot = name.indexOf('.');
    add(fam[0], { shape: name.slice(0, dot), operation: name.slice(dot + 1) }, fam[2], fam[3], 'none');
  }
});
for (const [, table] of FAMILIES)
  for (const name of Object.keys(table)) if (!SIMD.has(name)) throw new Error(`opcodes: ${name} has semantics but no opcode`);

/**
 * The Wasm name of a SIMD op of mid, from its kind and attributes: the inverse of `SIMD` (`v128.load_extend
 * {shape: i16x8, signed: true}` is `v128.load8x8_s`). For printing, and for a backend's table of instructions.
 */
export function simdName(kind: string, a: { shape?: string; operation?: string; signed?: boolean }): string {
  const shape = a.shape as Shape;
  const bits = shape && isShape(shape) ? laneBytes(shape) * 8 : 0;
  switch (kind) {
    case 'v128.load_extend':
      return `v128.load${bits / 2}x${LANES[shape]}_${a.signed ? 's' : 'u'}`;
    case 'v128.load_splat':
    case 'v128.load_zero':
    case 'v128.load_lane':
      return `v128.load${bits}${kind.slice('v128.load'.length)}`;
    case 'v128.store_lane':
      return `v128.store${bits}_lane`;
    case 'v128.shuffle':
      return 'i8x16.shuffle';
    case 'v128.splat':
    case 'v128.replace_lane':
      return `${shape}${kind.slice('v128'.length)}`;
    case 'v128.extract_lane':
      return `${shape}.extract_lane${a.signed === undefined ? '' : a.signed ? '_s' : '_u'}`;
    case 'v128.unop':
    case 'v128.binop':
    case 'v128.compare':
    case 'v128.shift':
    case 'v128.test':
      return `${shape}.${a.operation}`;
  }
  return kind; // v128.const, v128.load, v128.store, v128.bitselect
}

/** the access width in bytes of a load or store, which bounds its alignment */
export function accessBytes(name: string): number {
  const simd = SIMD.get(name);
  if (simd) return simd.bytes!;
  const m = name.match(/(load|store)(8|16|32)?/)!;
  if (m[2]) return Number(m[2]) / 8;
  return name.startsWith('i32') || name.startsWith('f32') ? 4 : 8;
}
