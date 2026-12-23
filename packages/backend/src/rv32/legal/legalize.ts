// legalize.ts — RV32 legalization of a translated module: the passes in order, and the check that what is left is
// legal. After all of them, no value has type v128, i64 or f64, and every op is one RV32IMAFC executes directly, with a
// short inline sequence the selector knows, or through a named helper (the list below).
//
//   rv32-v128  (split.ts + v128.ts)  wasm → wasm-rv32; v128 values become four words, SIMD ops scalar ops on the
//                                    words or the lanes (only for a module with a v128: CTK-009 S3)
//   rv32-i64   (split.ts + i64.ts)   wasm → wasm-rv32; i64 values become pairs (and the v128 pass's i64 lanes)
//   rv32-f64   (split.ts + f64.ts)   f64 values become pairs; f64 arithmetic calls helpers
//   rv32-f32   (fixups.ts)           f32 min/max/rounding/conversions/comparisons in terms of the F instructions
//   rv32-div   (fixups.ts)           i32 division traps, then RISC-V's div/rem
//   rv32-bits  (fixups.ts)           clz/ctz/popcnt as libgcc calls (not with `zbb`: then they are instructions)
//   dce, verifySSA, rv32-legal
//
// Bounds checks are not here: they are a pass of their own on mid (CTK-006's), which runs before this one,
// with the bounds-check optimization of opt/ (prepare.ts).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Module } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES, CHECK_OPT_OPS } from '@go-go-golems/ctk-mid';
import { i64Pass } from './i64.ts';
import { f64Pass } from './f64.ts';
import { bitsPass, divPass, f32Pass } from './fixups.ts';
import { splitPass } from './split.ts';
import { hasV128, v128Pass } from './v128.ts';

type AnyModule = Module<any>;

/**
 * how far to go: each stage includes the ones before it ('copy' only copies the module into the legalized IR; 'v128'
 * splits v128 values, in a module that has any, and only copies the others)
 */
export const STAGES = ['copy', 'v128', 'i64', 'f64', 'f32', 'div', 'bits'] as const;
export type Stage = (typeof STAGES)[number];

const copyPass = splitPass({ name: 'rv32-copy', type: null, cases: {} });

export interface LegalizeOptions {
  /** the last stage to run (default: all) */
  upTo?: Stage;
  /** check SSA, and after the last stage legality (default: true) */
  verify?: boolean;
  /** the core has Zbb: clz, ctz and popcnt are instructions (default: false, as ESP-IDF's -march for the P4) */
  zbb?: boolean;
  /** give each rebuilt value its source value as origin, for traces (split.ts; default: false, it keeps every stage's module alive) */
  keepOrigins?: boolean;
}

/** Legalize a translated module (a new module of the IR wasm-rv32; the original is not changed). */
export function legalize(mod: AnyModule, opts: LegalizeOptions = {}): AnyModule {
  const upTo = STAGES.indexOf(opts.upTo ?? 'bits');
  if (upTo < 0) throw new Error(`no stage ${opts.upTo} (stages: ${STAGES.join(', ')})`);
  const at = (s: Stage) => upTo >= STAGES.indexOf(s);
  // a module without v128 goes from mid straight into the i64 pass, as before the v128 pass existed
  const keep = opts.keepOrigins;
  const src = at('v128') && hasV128(mod) ? v128Pass(mod, keep) : mod;
  let m = at('i64') ? i64Pass(src, keep) : src === mod ? copyPass(mod, keep) : src;
  if (at('f64')) m = f64Pass(m, keep);
  if (at('f32')) m.apply(f32Pass);
  if (at('div')) m.apply(divPass);
  if (at('bits') && !opts.zbb) m.apply(bitsPass);
  m.apply(tk.std.dce);
  if (opts.verify !== false) {
    m.apply(tk.std.verifySSA);
    if (upTo === STAGES.length - 1) m.apply(opts.zbb ? verifyLegalZbb : verifyLegal);
  }
  return m;
}

// ------------------------------------------------------------------ what is legal
const I32_LEGAL = [
  'i32.const', 'i32.add', 'i32.sub', 'i32.mul', 'i32.and', 'i32.or', 'i32.xor', 'i32.shl', 'i32.shr_s', 'i32.shr_u',
  'i32.rotl', 'i32.rotr', 'i32.eqz', 'i32.eq', 'i32.ne', 'i32.lt_s', 'i32.lt_u',
  'i32.gt_s', 'i32.gt_u', 'i32.le_s', 'i32.le_u', 'i32.ge_s', 'i32.ge_u', 'i32.extend8_s', 'i32.extend16_s',
  'i32.reinterpret_f32',
];
const F32_LEGAL = ['f32.const', 'f32.add', 'f32.sub', 'f32.mul', 'f32.div', 'f32.sqrt', 'f32.reinterpret_i32'];
const TARGET = [
  'rv.mulh', 'rv.mulhu', 'rv.div', 'rv.divu', 'rv.rem', 'rv.remu', 'rv.fmin.s', 'rv.fmax.s', 'rv.fcvt.w.s',
  'rv.fcvt.wu.s', 'rv.fcvt.s.w', 'rv.fcvt.s.wu', 'rv.feq.s', 'rv.flt.s', 'rv.fle.s', 'rv.fsgnj.s', 'rv.fsgnjn.s',
  'rv.fsgnjx.s', 'trap_if', 'helper', 'pair.load', 'pair.store', 'global.get_pair', 'global.set_pair',
  'global.get_v128', 'global.set_v128',
];
const REST = [
  // control and values
  'param', 'arg', 'jump', 'br', 'switch', 'goto', 'goto.label', 'ret', 'trap', 'unreachable', 'select', 'call', 'call_indirect', 'proj',
  'tail.call', 'tail.call_indirect', 'tail.label', 'tail.goto',
  'global.get', 'global.set',
  // memory, tables and references: runtime calls or short sequences in selection
  'memory.size', 'memory.grow', 'memory.fill', 'memory.copy', 'memory.init', 'data.drop', 'table.get', 'table.set',
  'table.size', 'table.grow', 'table.fill', 'table.copy', 'table.init', 'elem.drop', 'ref.null', 'ref.is_null',
  'ref.func',
  // the bounds check of CTK-006's legalization (mid's legalize.ts): RV32 has no guard region and checks every access;
  // and the ops of the bounds-check optimization (opt/checks.ts: mem.checks, mem.inbounds)
  'mem.check', ...CHECK_OPT_OPS,
];
const MEMORY = [...LOADS, ...STORES].filter(n => n.startsWith('i32.') || n.startsWith('f32.'));

/** the ops a legalized module may contain (RV32IMAFC, the default) */
export const LEGAL_OPS: ReadonlySet<string> = new Set([...I32_LEGAL, ...F32_LEGAL, ...MEMORY, ...TARGET, ...REST]);
/** with Zbb: clz, ctz and popcnt too */
export const LEGAL_OPS_ZBB: ReadonlySet<string> = new Set([...LEGAL_OPS, 'i32.clz', 'i32.ctz', 'i32.popcnt']);

/** a pass that throws unless every value of the module has an op of `ops` and no value has type v128, i64 or f64 */
const legalCheck = (ops: ReadonlySet<string>) =>
  tk.pass('rv32-legal').run(f => {
    for (const v of f.values() as AnyValue[]) {
      if (!ops.has(v.kind)) throw new Error(`rv32-legal: ${f.name}: ${v.ref} (${v.kind}) is not legal on RV32`);
      const t = v.type;
      if (t === 'i64' || t === 'f64' || t === 'v128') throw new Error(`rv32-legal: ${f.name}: ${v.ref} (${v.kind}) has type ${t}`);
    }
  });
export const verifyLegal = legalCheck(LEGAL_OPS);
export const verifyLegalZbb = legalCheck(LEGAL_OPS_ZBB);
