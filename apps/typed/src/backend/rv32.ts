// rv32.ts — `rv32`, the machine IR between `typed` and the image: a toolkit IR (tk.frag.edges, tk.frag.machine) whose
// ops are RV32IMF instructions and a few pseudo-instructions, on virtual registers. A value is an instruction and its
// result; its arguments are the instructions whose results it reads, as in `typed`'s value trees. Locals are not SSA:
// `lget L` names local L's register (it emits nothing) and `lset L, v` copies v into it, so a local keeps one location
// for its whole life and the allocator sees locals and temporaries, as the workbench's backend did.
//
// Pseudo-instructions, expanded when the function is emitted (emit.ts), each with its own checks and scratch registers:
//   cmp cc a, b     a comparison into 0 or 1 (slt, sltu, xor/sltiu …), or fused into the branch that is its only use
//   div rem divu remu   with the division-by-zero (and, for div, overflow) test before them, as the evaluator traps
//   caddr r, p      lw the capacity, bltu p over an ebreak, r + (p << 1)
//   aaddr off       sp + (outgoing area) + off;  zero off, bytes: the frame array zeroed
//   fround rm a     floor, ceil, trunc on f32: |x| >= 2^23, inf and NaN are their own result, else fcvt.w.s, fcvt.s.w
//                   in the direction, with x's sign
//   call f(args)    ilp32f: arguments into a0-a7, fa0-fa7 and the outgoing words, jal, the result out of a0 or fa0;
//                   callr (a record result) and leaf k (one of its leaves, where ilp32f returns it)
//   li 0            is x0: never allocated, never emitted
//
// Every op has an eval lambda, so the selected program runs on the toolkit's interpreter (the evaluator's context:
// locals by index, memory, frames), and an asm template, so tk.std.asm prints it with the allocator's registers.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, IR } from '@go-go-golems/compiler-toolkit';
import { Trap, binop, type RunContext } from '../ir.ts';
import { F32_BINARY, F32_COMPARE, F32_UNARY, fromBits, isNaNBits, toBits } from '../f32.ts';

export type Cls = 'x' | 'f';

const step = (c: RunContext) => {
  if (++c.steps > c.limit) throw new Trap('step limit ' + c.limit, true);
};
const check = (c: RunContext, a: number, w: number) => {
  if (a < 0 || a + w > c.mem.byteLength) throw new Trap('memory access outside guest memory: ' + a);
};

/** the comparisons `cmp` takes, as binop names */
export const CC = ['eq', 'ne', 'lt', 'ge', 'ltu', 'geu', 'gt', 'le', 'gtu', 'leu'] as const;

const R_OPS: Record<string, (a: number, b: number) => number> = {
  add: (a, b) => (a + b) | 0,
  sub: (a, b) => (a - b) | 0,
  mul: (a, b) => Math.imul(a, b),
  mulh: (a, b) => Number((BigInt(a) * BigInt(b)) >> 32n) | 0,
  mulhu: (a, b) => Number((BigInt(a >>> 0) * BigInt(b >>> 0)) >> 32n) | 0,
  and: (a, b) => a & b,
  or: (a, b) => a | b,
  xor: (a, b) => a ^ b,
  sll: (a, b) => a << (b & 31),
  srl: (a, b) => (a >>> (b & 31)) | 0,
  sra: (a, b) => a >> (b & 31),
  slt: (a, b) => +(a < b),
  sltu: (a, b) => +(a >>> 0 < b >>> 0),
};
const I_OPS: Record<string, (a: number, imm: number) => number> = {
  addi: (a, i) => (a + i) | 0,
  andi: (a, i) => a & i,
  ori: (a, i) => a | i,
  xori: (a, i) => a ^ i,
  slti: (a, i) => +(a < i),
  sltiu: (a, i) => +(a >>> 0 < i >>> 0),
  slli: (a, i) => a << (i & 31),
  srli: (a, i) => (a >>> (i & 31)) | 0,
  srai: (a, i) => a >> (i & 31),
};
const DIV: Record<string, string> = { div: 'div', rem: 'rem', divu: 'divu', remu: 'remu' };
/** f32 ops: the instruction, its operands' meaning on bits, and the class of its result */
const F_BIN: Record<string, [(a: number, b: number) => number, Cls]> = {
  'fadd.s': [F32_BINARY.fadd, 'f'],
  'fsub.s': [F32_BINARY.fsub, 'f'],
  'fmul.s': [F32_BINARY.fmul, 'f'],
  'fdiv.s': [F32_BINARY.fdiv, 'f'],
  'fmin.s': [F32_BINARY.fmin, 'f'],
  'fmax.s': [F32_BINARY.fmax, 'f'],
  'fsgnj.s': [F32_BINARY.fcopysign, 'f'],
  'fsgnjn.s': [(a, b) => (a & 0x7fffffff) | (~b & -0x80000000), 'f'],
  'fsgnjx.s': [(a, b) => a ^ (b & -0x80000000), 'f'],
  'feq.s': [F32_COMPARE.feq, 'x'],
  'flt.s': [F32_COMPARE.flt, 'x'],
  'fle.s': [F32_COMPARE.fle, 'x'],
};
const F_UN: Record<string, [(a: number) => number, Cls]> = {
  'fsqrt.s': [F32_UNARY.fsqrt, 'f'],
  'fcvt.w.s': [F32_UNARY.f2i, 'x'],
  'fcvt.wu.s': [F32_UNARY.f2u, 'x'],
  'fcvt.s.w': [F32_UNARY.i2f, 'f'],
  'fcvt.s.wu': [F32_UNARY.u2f, 'f'],
  'fmv.x.w': [a => a | 0, 'x'],
  'fmv.w.x': [a => a | 0, 'f'],
};
/** the rounding modes fround names: RDN floor, RUP ceil, RTZ trunc */
export const RNE = 0,
  RTZ = 1,
  RDN = 2,
  RUP = 3;
const ROUND: Record<number, string> = { [RDN]: 'ffloor', [RUP]: 'fceil', [RTZ]: 'ftrunc' };

/** the ops whose result is in an f register, by kind (lget, call, leaf and param carry an `f` attribute) */
export const F_RESULT: ReadonlySet<string> = new Set([
  ...Object.keys(F_BIN).filter(k => F_BIN[k][1] === 'f'),
  ...Object.keys(F_UN).filter(k => F_UN[k][1] === 'f'),
  'flw',
  'fround',
]);
/** the class of a value's result: x, f, or none (a statement, a terminator, a record call, a tuple) */
export function clsOf(v: AnyValue): Cls | null {
  const k = v.kind;
  if (!v.hasResult || k === 'callr' || k === 'tuple') return null;
  if (k === 'lget' || k === 'call' || k === 'leaf' || k === 'param') return v.attrs.f ? 'f' : 'x';
  return F_RESULT.has(k) ? 'f' : 'x';
}

function defineOps(ir: any): void {
  ir.op('li', { attrs: { imm: 'i32' }, asm: 'li {d}, {imm}', eval: (_: unknown, { imm }: any) => imm });
  ir.op('lget', {
    attrs: { local: 'int', f: 'bool?' },
    asm: '# {d} = local {local}',
    eval: (_: unknown, { local }: any, c: RunContext) => c.L[local],
  });
  ir.op('lset', {
    args: 1,
    attrs: { local: 'int', f: 'bool?' },
    result: false,
    effect: 'write',
    asm: 'mv local{local}, {0}',
    eval: ([x]: number[], { local }: any, c: RunContext) => {
      c.L[local] = x;
    },
  });
  for (const [k, f] of Object.entries(R_OPS))
    ir.op(k, { args: 2, asm: `${k} {d}, {0}, {1}`, eval: ([a, b]: number[]) => f(a, b) });
  for (const [k, f] of Object.entries(I_OPS))
    ir.op(k, { args: 1, attrs: { imm: 'i32' }, asm: `${k} {d}, {0}, {imm}`, eval: ([a]: number[], { imm }: any) => f(a, imm) });
  for (const k of Object.keys(DIV))
    ir.op(k, { args: 2, effect: 'trap', asm: `${k} {d}, {0}, {1}`, eval: ([a, b]: number[]) => binop(DIV[k], a, b) });
  ir.op('cmp', {
    args: 2,
    attrs: { cc: 'str' },
    asm: 'cmp.{cc} {d}, {0}, {1}',
    eval: ([a, b]: number[], { cc }: any) => binop(cc, a, b),
  });
  for (const [k, w] of [
    ['lw', 4],
    ['lhu', 2],
    ['flw', 4],
  ] as const)
    ir.op(k, {
      args: 1,
      attrs: { off: 'i32' },
      effect: 'read',
      asm: `${k} {d}, {off}({0})`,
      eval: ([p]: number[], { off }: any, c: RunContext) => {
        check(c, p + off, w);
        return w === 4 ? c.mem.getInt32(p + off, true) : c.mem.getUint16(p + off, true);
      },
    });
  for (const [k, w] of [
    ['sw', 4],
    ['sh', 2],
    ['fsw', 4],
  ] as const)
    ir.op(k, {
      args: 2,
      attrs: { off: 'i32' },
      result: false,
      effect: 'write',
      asm: `${k} {1}, {off}({0})`,
      eval: ([p, x]: number[], { off }: any, c: RunContext) => {
        check(c, p + off, w);
        if (w === 4) c.mem.setInt32(p + off, x, true);
        else c.mem.setUint16(p + off, x & 65535, true);
      },
    });
  for (const [k, [f]] of Object.entries(F_BIN))
    ir.op(k, { args: 2, asm: `${k} {d}, {0}, {1}`, eval: ([a, b]: number[]) => f(a, b) });
  for (const [k, [f]] of Object.entries(F_UN)) ir.op(k, { args: 1, asm: `${k} {d}, {0}`, eval: ([a]: number[]) => f(a) });
  ir.op('fround', {
    args: 1,
    attrs: { rm: 'int' },
    asm: 'fround.{rm} {d}, {0}',
    eval: ([a]: number[], { rm }: any) => F32_UNARY[ROUND[rm]](a),
  });
  ir.op('caddr', {
    args: 2,
    effect: 'trap',
    asm: 'caddr {d}, {0}, {1}',
    eval: ([r, p]: number[], _: unknown, c: RunContext) => {
      check(c, r, 4);
      if (p >>> 0 >= c.mem.getInt32(r, true) >>> 0) throw new Trap('checked address out of range');
      return (r + (p << 1)) | 0;
    },
  });
  ir.op('aaddr', {
    attrs: { off: 'int' },
    asm: 'aaddr {d}, frame+{off}',
    eval: (_: unknown, { off }: any, c: RunContext) => (c.frame + off) | 0,
  });
  ir.op('zero', {
    attrs: { off: 'int', bytes: 'int' },
    result: false,
    effect: 'write',
    asm: 'zero frame+{off}, {bytes}',
    eval: (_: unknown, { off, bytes }: any, c: RunContext) => {
      c.bytes.fill(0, c.frame + off, c.frame + off + bytes);
    },
  });
  ir.op('call', {
    args: '*',
    attrs: { callee: 'str', f: 'bool?' },
    effect: 'call',
    asm: 'call {d}, {callee}',
    eval: (args: number[], { callee }: any, c: RunContext) => c.call(callee, args) as number,
  });
  ir.op('callr', {
    args: '*',
    attrs: { callee: 'str' },
    effect: 'call',
    asm: 'call {callee}',
    eval: (args: number[], { callee }: any, c: RunContext) => c.call(callee, args),
  });
  ir.op('leaf', {
    args: 1,
    attrs: { k: 'int', f: 'bool?' },
    asm: '# {d} = leaf {k} of {0}',
    eval: ([r]: [readonly number[]], { k }: any) => r[k],
  });
  ir.op('tuple', { args: '*', asm: '# tuple', eval: (args: number[]) => args });
}

/** The RV32 machine IR. */
export const Rv32: IR<any> = (() => {
  const ir: any = tk.ir('rv32').use(tk.frag.edges, tk.frag.machine);
  defineOps(ir);
  // a statement is a step of the evaluator's count only in `typed`; here the terminators just go where they go, and
  // trap is a run-time trap
  ir.extend('jump', { asm: 'j {t0}' });
  ir.extend('br', { asm: ['bnez {0}, {t0}', 'j {t1}'] });
  ir.extend('ret', { asm: ['# return {0}', 'ret'] });
  ir.extend('trap', {
    control: () => {
      throw new Trap('unreachable');
    },
    asm: 'ebreak',
  });
  return ir;
})();

export const isZeroLi = (v: AnyValue): boolean => v.kind === 'li' && v.attrs.imm === 0;
export { step as rvStep, fromBits, toBits, isNaNBits };
