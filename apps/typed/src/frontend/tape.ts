// tape.ts — the tape: the Typed front end's output, one flat array of numbers per function. Each operation is one
// opcode cell followed by its operand cells. The opcodes are WebAssembly's, plus pseudo-ops for UTF-16 text buffers
// (0xf1-0xf3), the RV32F rules where WebAssembly differs (0xf4-0xf7) and frame arrays (0xf8, 0xf9).
// Ported from ds-js-os compiler/typed/tape.js (via compiler-workbench vendor/ds-js-os, commit b19062b).

const I32 = 0x7f, F32 = 0x7d, VOID = 0x40, ANY = 0;

// Effects, a bit set per opcode.
const STORES = 1;   // writes memory
const LOADS = 2;    // reads memory
const CALLS = 4;    // calls a function (the callee's effects are its own)
const BRANCHES = 8; // may transfer control away from the next operation
const TRAPS = 16;   // may trap (division checks, address checks, unreachable)
const CONTROL = 32; // opens, separates or closes a structured block, or leaves the function

// Operand formats, for decoding WebAssembly bytes and for tools: "type" is a block type cell,
// "u" an unsigned index or memory immediate, "s" a signed literal, "f" an f32 literal: the cell holds its IEEE
// bits as a signed i32 (exact, and comparable as a number), the Wasm bytes its four little-endian bytes.
// [code, constant name, operation name, operand formats, pops, pushes, effects]
// A call's pops are its callee's parameters (null: the callee's signature decides).
const ROWS: [number, string, string, string[], number[] | null, number[], number][] = [
    [0x00, "UNREACHABLE", "unreachable", [], [], [], TRAPS | CONTROL | BRANCHES],
    [0x02, "BLOCK", "block", ["type"], [], [], CONTROL],
    [0x03, "LOOP", "loop", ["type"], [], [], CONTROL],
    [0x04, "IF", "if", ["type"], [I32], [], CONTROL | BRANCHES],
    [0x05, "ELSE", "else", [], [], [], CONTROL | BRANCHES],
    [0x0b, "END", "end", [], [], [], CONTROL],
    [0x0c, "BR", "br", ["u"], [], [], CONTROL | BRANCHES],
    [0x0d, "BR_IF", "br_if", ["u"], [I32], [], BRANCHES],
    [0x0f, "RETURN", "return", [], [ANY], [], CONTROL | BRANCHES],
    [0x10, "CALL", "call", ["u"], null, [ANY], CALLS],
    [0x1a, "DROP", "drop", [], [ANY], [], 0],
    [0x20, "LOCAL_GET", "local.get", ["u"], [], [ANY], 0],
    [0x21, "LOCAL_SET", "local.set", ["u"], [ANY], [], 0],
    [0x28, "I32_LOAD", "i32.load", ["u", "u"], [I32], [I32], LOADS],
    [0x2a, "F32_LOAD", "f32.load", ["u", "u"], [I32], [F32], LOADS],
    [0x2f, "I32_LOAD16_U", "i32.load16_u", ["u", "u"], [I32], [I32], LOADS],
    [0x36, "I32_STORE", "i32.store", ["u", "u"], [I32, I32], [], STORES],
    [0x38, "F32_STORE", "f32.store", ["u", "u"], [I32, F32], [], STORES],
    [0x3b, "I32_STORE16", "i32.store16", ["u", "u"], [I32, I32], [], STORES],
    [0x41, "I32_CONST", "i32.const", ["s"], [], [I32], 0],
    [0x43, "F32_CONST", "f32.const", ["f"], [], [F32], 0],
    [0x45, "I32_EQZ", "i32.eqz", [], [I32], [I32], 0],
    [0x46, "I32_EQ", "i32.eq", [], [I32, I32], [I32], 0],
    [0x47, "I32_NE", "i32.ne", [], [I32, I32], [I32], 0],
    [0x48, "I32_LT_S", "i32.lt_s", [], [I32, I32], [I32], 0],
    [0x49, "I32_LT_U", "i32.lt_u", [], [I32, I32], [I32], 0],
    [0x4a, "I32_GT_S", "i32.gt_s", [], [I32, I32], [I32], 0],
    [0x4b, "I32_GT_U", "i32.gt_u", [], [I32, I32], [I32], 0],
    [0x4c, "I32_LE_S", "i32.le_s", [], [I32, I32], [I32], 0],
    [0x4d, "I32_LE_U", "i32.le_u", [], [I32, I32], [I32], 0],
    [0x4e, "I32_GE_S", "i32.ge_s", [], [I32, I32], [I32], 0],
    [0x4f, "I32_GE_U", "i32.ge_u", [], [I32, I32], [I32], 0],
    // f32 comparisons: false when an operand is NaN, except ne (true), in WebAssembly and RV32F alike.
    [0x5b, "F32_EQ", "f32.eq", [], [F32, F32], [I32], 0],
    [0x5c, "F32_NE", "f32.ne", [], [F32, F32], [I32], 0],
    [0x5d, "F32_LT", "f32.lt", [], [F32, F32], [I32], 0],
    [0x5e, "F32_GT", "f32.gt", [], [F32, F32], [I32], 0],
    [0x5f, "F32_LE", "f32.le", [], [F32, F32], [I32], 0],
    [0x60, "F32_GE", "f32.ge", [], [F32, F32], [I32], 0],
    [0x6a, "I32_ADD", "i32.add", [], [I32, I32], [I32], 0],
    [0x6b, "I32_SUB", "i32.sub", [], [I32, I32], [I32], 0],
    [0x6c, "I32_MUL", "i32.mul", [], [I32, I32], [I32], 0],
    [0x6d, "I32_DIV_S", "i32.div_s", [], [I32, I32], [I32], TRAPS],
    [0x6e, "I32_DIV_U", "i32.div_u", [], [I32, I32], [I32], TRAPS],
    [0x6f, "I32_REM_S", "i32.rem_s", [], [I32, I32], [I32], TRAPS],
    [0x70, "I32_REM_U", "i32.rem_u", [], [I32, I32], [I32], TRAPS],
    [0x71, "I32_AND", "i32.and", [], [I32, I32], [I32], 0],
    [0x72, "I32_OR", "i32.or", [], [I32, I32], [I32], 0],
    [0x73, "I32_XOR", "i32.xor", [], [I32, I32], [I32], 0],
    // Shifts use the low five bits of the count, in WebAssembly and RV32 alike.
    [0x74, "I32_SHL", "i32.shl", [], [I32, I32], [I32], 0],
    [0x75, "I32_SHR_S", "i32.shr_s", [], [I32, I32], [I32], 0],
    [0x76, "I32_SHR_U", "i32.shr_u", [], [I32, I32], [I32], 0],
    // f32 arithmetic, rounded to nearest even. abs, neg and copysign change only the sign bit (NaN payloads kept);
    // ceil, floor and trunc round to an integral f32 (an |x| >= 2^23 is integral already).
    [0x8b, "F32_ABS", "f32.abs", [], [F32], [F32], 0],
    [0x8c, "F32_NEG", "f32.neg", [], [F32], [F32], 0],
    [0x8d, "F32_CEIL", "f32.ceil", [], [F32], [F32], 0],
    [0x8e, "F32_FLOOR", "f32.floor", [], [F32], [F32], 0],
    [0x8f, "F32_TRUNC", "f32.trunc", [], [F32], [F32], 0],
    [0x91, "F32_SQRT", "f32.sqrt", [], [F32], [F32], 0],
    [0x92, "F32_ADD", "f32.add", [], [F32, F32], [F32], 0],
    [0x93, "F32_SUB", "f32.sub", [], [F32, F32], [F32], 0],
    [0x94, "F32_MUL", "f32.mul", [], [F32, F32], [F32], 0],
    [0x95, "F32_DIV", "f32.div", [], [F32, F32], [F32], 0],
    [0x98, "F32_COPYSIGN", "f32.copysign", [], [F32, F32], [F32], 0],
    // i32 -> f32 and u32 -> f32, rounded to nearest even; the bits of an f32 as an i32 and back.
    [0xb2, "F32_CONVERT_I32_S", "f32.convert_i32_s", [], [I32], [F32], 0],
    [0xb3, "F32_CONVERT_I32_U", "f32.convert_i32_u", [], [I32], [F32], 0],
    [0xbc, "I32_REINTERPRET_F32", "i32.reinterpret_f32", [], [F32], [I32], 0],
    [0xbe, "F32_REINTERPRET_I32", "f32.reinterpret_i32", [], [I32], [F32], 0],
    // Pseudo-ops, only in the numeric tape. Each operand is a local, except where noted.
    // receiver position: the address of receiver[position], after checking position against the
    // receiver's capacity; an i32.load16_u or i32.store16 at offset 4 follows.
    [0xf1, "CHECKED_ADDRESS", "text.checked_address", ["u", "u"], [], [I32], TRAPS],
    // address literal: store the UTF-16 units of literal number `literal` (fn.literals) at
    // address + 4, after a check that covers the whole range.
    [0xf2, "LITERAL_STORES", "text.literal_stores", ["u", "u"], [], [], STORES],
    // receiver position j (j a number): the address of receiver[position + j] without a check;
    // written by loop versioning (the version pass) inside a loop whose range it has proved.
    [0xf3, "UNCHECKED_ADDRESS", "text.unchecked_address", ["u", "u", "u"], [], [I32], 0],
    // Where WebAssembly and RV32F differ, Typed takes RV32F's rule (one instruction on the device) and the Wasm
    // backend expands these to it. f32 -> i32 truncates toward zero and saturates; NaN gives 2^31 - 1 (fcvt.w.s
    // rtz; Wasm's i32.trunc_sat_f32_s gives 0). min and max return the other operand when one is NaN, the
    // canonical NaN when both are, and order -0 below +0 (fmin.s, fmax.s; Wasm's f32.min and f32.max give NaN).
    [0xf4, "I32_TRUNC_F32", "f32.to_i32", [], [F32], [I32], 0],
    [0xf5, "F32_MIN", "f32.min_num", [], [F32, F32], [F32], 0],
    [0xf6, "F32_MAX", "f32.max_num", [], [F32, F32], [F32], 0],
    // f32 -> u32 toward zero, saturating (negative values give 0); NaN gives 2^32 - 1 (fcvt.wu.s rtz; Wasm's
    // i32.trunc_sat_f32_u gives 0).
    [0xf7, "U32_TRUNC_F32", "f32.to_u32", [], [F32], [I32], 0],
    // Local arrays (PICOCALC-TYPED-VALUES). offset (a number): the address of byte `offset` of the function's array
    // area, fn.arrayBytes long (RV32: in the frame; WebAssembly: a static area at the top of the module's memory).
    [0xf8, "ARRAY_ADDRESS", "array.address", ["u"], [], [I32], 0],
    // offset bytes (numbers): zero `bytes` bytes of the array area from `offset`, where an array is declared.
    [0xf9, "ARRAY_ZERO", "array.zero", ["u", "u"], [], [], STORES],
];

export interface TapeRow {
  readonly code: number;
  readonly constant: string;
  readonly name: string;
  readonly cells: number;
  readonly operands: readonly string[];
  /** value types popped (0: the type of the local, callee or function); null for a call */
  readonly pop: readonly number[] | null;
  readonly push: readonly number[];
  readonly effects: number;
}

export interface TapeOp {
  readonly ordinal: number;
  readonly offset: number;
  readonly length: number;
  readonly op: string;
  readonly opcode: number;
  readonly operands: number[];
}

const rows: TapeRow[] = [];
const byCode: (TapeRow | undefined)[] = new Array(256).fill(undefined);
export const cells = new Int8Array(256).fill(-1);
export const effects = new Uint8Array(256);
const constants: Record<string, number> = {};
for (const [code, constant, name, operands, pop, push, effect] of ROWS) {
  const row: TapeRow = Object.freeze({ code, constant, name, cells: operands.length, operands: Object.freeze(operands),
    pop: pop && Object.freeze(pop), push: Object.freeze(push), effects: effect });
  rows.push(row);
  byCode[code] = row;
  cells[code] = operands.length;
  effects[code] = effect;
  constants[constant] = code;
}
export { I32, F32, VOID, ANY, STORES, LOADS, CALLS, BRANCHES, TRAPS, CONTROL };
export const ROWS_BY_CODE: readonly TapeRow[] = Object.freeze(rows);
export const row = (code: number): TapeRow | undefined => byCode[code];
export const opName = (code: number): string | undefined => byCode[code]?.name;

/** the offset of the operation after the one at `at`; NaN for an opcode outside the tape */
export function next(tape: ArrayLike<number>, at: number): number {
  const n = cells[tape[at]];
  return n >= 0 ? at + 1 + n : NaN;
}

/** decode a tape into operation records */
export function decode(tape: ArrayLike<number>): TapeOp[] {
  const operations: TapeOp[] = [];
  let at = 0;
  while (at < tape.length) {
    const offset = at;
    const opcode = tape[at++];
    const r = byCode[opcode];
    if (!r) throw new Error('unknown tape opcode ' + opcode + ' at ' + offset);
    const operands = r.operands.map(() => tape[at++]);
    if (at > tape.length) throw new Error('truncated tape operation at ' + offset);
    operations.push({ ordinal: operations.length, offset, length: at - offset, op: r.name, opcode, operands });
  }
  return operations;
}

export const UNREACHABLE = constants.UNREACHABLE;
export const BLOCK = constants.BLOCK;
export const LOOP = constants.LOOP;
export const IF = constants.IF;
export const ELSE = constants.ELSE;
export const END = constants.END;
export const BR = constants.BR;
export const BR_IF = constants.BR_IF;
export const RETURN = constants.RETURN;
export const CALL = constants.CALL;
export const DROP = constants.DROP;
export const LOCAL_GET = constants.LOCAL_GET;
export const LOCAL_SET = constants.LOCAL_SET;
export const I32_LOAD = constants.I32_LOAD;
export const F32_LOAD = constants.F32_LOAD;
export const I32_LOAD16_U = constants.I32_LOAD16_U;
export const I32_STORE = constants.I32_STORE;
export const F32_STORE = constants.F32_STORE;
export const I32_STORE16 = constants.I32_STORE16;
export const I32_CONST = constants.I32_CONST;
export const F32_CONST = constants.F32_CONST;
export const I32_EQZ = constants.I32_EQZ;
export const I32_EQ = constants.I32_EQ;
export const I32_NE = constants.I32_NE;
export const I32_LT_S = constants.I32_LT_S;
export const I32_LT_U = constants.I32_LT_U;
export const I32_GT_S = constants.I32_GT_S;
export const I32_GT_U = constants.I32_GT_U;
export const I32_LE_S = constants.I32_LE_S;
export const I32_LE_U = constants.I32_LE_U;
export const I32_GE_S = constants.I32_GE_S;
export const I32_GE_U = constants.I32_GE_U;
export const F32_EQ = constants.F32_EQ;
export const F32_NE = constants.F32_NE;
export const F32_LT = constants.F32_LT;
export const F32_GT = constants.F32_GT;
export const F32_LE = constants.F32_LE;
export const F32_GE = constants.F32_GE;
export const I32_ADD = constants.I32_ADD;
export const I32_SUB = constants.I32_SUB;
export const I32_MUL = constants.I32_MUL;
export const I32_DIV_S = constants.I32_DIV_S;
export const I32_DIV_U = constants.I32_DIV_U;
export const I32_REM_S = constants.I32_REM_S;
export const I32_REM_U = constants.I32_REM_U;
export const I32_AND = constants.I32_AND;
export const I32_OR = constants.I32_OR;
export const I32_XOR = constants.I32_XOR;
export const I32_SHL = constants.I32_SHL;
export const I32_SHR_S = constants.I32_SHR_S;
export const I32_SHR_U = constants.I32_SHR_U;
export const F32_ABS = constants.F32_ABS;
export const F32_NEG = constants.F32_NEG;
export const F32_CEIL = constants.F32_CEIL;
export const F32_FLOOR = constants.F32_FLOOR;
export const F32_TRUNC = constants.F32_TRUNC;
export const F32_SQRT = constants.F32_SQRT;
export const F32_ADD = constants.F32_ADD;
export const F32_SUB = constants.F32_SUB;
export const F32_MUL = constants.F32_MUL;
export const F32_DIV = constants.F32_DIV;
export const F32_COPYSIGN = constants.F32_COPYSIGN;
export const F32_CONVERT_I32_S = constants.F32_CONVERT_I32_S;
export const F32_CONVERT_I32_U = constants.F32_CONVERT_I32_U;
export const I32_REINTERPRET_F32 = constants.I32_REINTERPRET_F32;
export const F32_REINTERPRET_I32 = constants.F32_REINTERPRET_I32;
export const CHECKED_ADDRESS = constants.CHECKED_ADDRESS;
export const LITERAL_STORES = constants.LITERAL_STORES;
export const UNCHECKED_ADDRESS = constants.UNCHECKED_ADDRESS;
export const I32_TRUNC_F32 = constants.I32_TRUNC_F32;
export const F32_MIN = constants.F32_MIN;
export const F32_MAX = constants.F32_MAX;
export const U32_TRUNC_F32 = constants.U32_TRUNC_F32;
export const ARRAY_ADDRESS = constants.ARRAY_ADDRESS;
export const ARRAY_ZERO = constants.ARRAY_ZERO;
