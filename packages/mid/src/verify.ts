// verify.ts — mid's verifier: the types of operands, edges and returns, the frame ops' shape, and the facts' places
// (design §8). `tk.std.verifySSA` checks the rest (one terminator per block, dominance, block parameters' arity); run
// both after construction and after a pass. It lists every problem it finds, and throws.
//
// Types are strict inside a function: an i32 operand takes no ptr (`ptr.toint` first) and a ptr operand no i32
// (`ptr.fromint`); an address takes either. At a call, where the module's function types are Wasm's, a ptr argument
// passes an i32 parameter and the other way round (a ptr is an i32 in wasm32's data layout).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { tailCall } from './functions.ts';
import { ARG_TYPE, Mid, V128_ACCESS_KINDS } from './ir.ts';
import type { IrType, ModuleMeta } from './ir.ts';
import { LOADS, SIGS, STORES } from './opcodes.ts';
import { BINARY, UNARY } from './numeric.ts';
import type { ParamFacts } from './facts.ts';

const NUMERIC: ReadonlySet<string> = new Set([...Object.keys(UNARY), ...Object.keys(BINARY)]);
const LOAD_KINDS: ReadonlySet<string> = new Set(LOADS);
const STORE_KINDS: ReadonlySet<string> = new Set(STORES);
const ADDR = 'address';
/** the operand types of ops whose types do not depend on attributes; `address` is an i32 or a ptr */
const OPERANDS: Record<string, readonly string[]> = {
  'ptr.add': ['ptr', 'i32'],
  'ptr.fromint': ['i32'],
  'ptr.toint': ['ptr'],
  'memory.grow': ['i32'],
  'memory.fill': [ADDR, 'i32', 'i32'],
  'memory.copy': [ADDR, ADDR, 'i32'],
  'memory.init': [ADDR, 'i32', 'i32'],
  'mem.check': [ADDR],
  'mem.checks': [ADDR],
  'mem.inbounds': [ADDR],
  'table.get': ['i32'],
  'tail.label': [ADDR],
  'frame.leave': ['ptr'],
  'stack.slot': ['ptr'],
  'i32.add_overflow': ['i32', 'i32'],
  'i32.sub_overflow': ['i32', 'i32'],
  'i32.mul_overflow': ['i32', 'i32'],
  'i64.mulh_u': ['i64', 'i64'],
  'i64.mulh_s': ['i64', 'i64'],
};
const PARAM_FACT_KEYS: ReadonlySet<string> = new Set(['noalias', 'nonnull', 'deref']);

const fits = (t: IrType, want: string): boolean => (want === ADDR ? t === 'i32' || t === 'ptr' : t === want);
/** at a call boundary: equal, or ptr and i32 */
const passes = (t: IrType, want: string): boolean => t === want || (t === 'ptr' && want === 'i32') || (t === 'i32' && want === 'ptr');
const isPow2 = (n: number): boolean => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;

/** Consumers of the standard instruction set can take an append-only private
 * definition after projection. Check live instructions, not registered names.
 * This does not authorize changing the semantics of a standard operation. */
export function requireStandardMid(fn: Fn<any>, also?: ReadonlySet<string>): void {
  if (fn.ir === Mid) return;
  for (const v of fn.values()) {
    if (!Mid.ops().has(v.kind) && !also?.has(v.kind)) throw new Error(`${fn.name}: lower private operation ${v.kind} before consuming standard Mid`);
  }
}

/** the problems of one function, as lines */
export function midProblems(fn: any): string[] {
  const out: string[] = [];
  const meta: Partial<ModuleMeta> = fn.module?.meta ?? {};
  const at = (v: AnyValue) => `${v.ref} (${v.kind}) in ${v.block?.name}`;
  const operand = (v: AnyValue, i: number, want: string) => {
    const t = v.args[i]?.type as IrType;
    if (!fits(t, want)) out.push(`${at(v)}: operand ${i} is ${t ?? 'untyped'}, expected ${want === ADDR ? 'i32 or ptr' : want}`);
  };
  const call = (v: AnyValue, params: readonly string[], args: readonly AnyValue[], results: readonly string[]) => {
    if (args.length !== params.length) out.push(`${at(v)}: ${args.length} arguments, the callee takes ${params.length}`);
    else args.forEach((a, i) => passes(a.type, params[i]) || out.push(`${at(v)}: argument ${i} is ${a.type}, the callee takes ${params[i]}`));
    // A tail transfer has no SSA result. Its callee returns directly to the
    // enclosing function's caller, so the enclosing results are the contract.
    const ty: readonly string[] | undefined = tailCall(v)
      ? fn.meta.results
      : v.attrs.ty === '' ? [] : (v.attrs.ty as string).split(',');
    if (!ty) return;
    if (ty.length !== results.length || ty.some((t, i) => !passes(t as IrType, results[i])))
      out.push(`${at(v)}: results [${ty.join(' ')}], the callee returns [${results.join(' ')}]`);
  };

  // the parameters' facts
  const params: readonly string[] = fn.meta.params ?? [];
  const pf: readonly (ParamFacts | undefined)[] | undefined = fn.meta.paramFacts;
  if (pf) {
    if (pf.length > params.length) out.push(`meta.paramFacts has ${pf.length} entries for ${params.length} parameters`);
    pf.forEach((f, i) => {
      if (!f) return;
      if (params[i] !== 'ptr') out.push(`meta.paramFacts[${i}]: parameter ${i} is ${params[i]}, facts are for ptr parameters`);
      for (const k of Object.keys(f)) if (!PARAM_FACT_KEYS.has(k)) out.push(`meta.paramFacts[${i}]: unknown fact '${k}'`);
      if (f.deref !== undefined && !(Number.isInteger(f.deref) && f.deref > 0)) out.push(`meta.paramFacts[${i}]: deref ${f.deref} is not a positive integer`);
    });
  }

  const symbols = new Map<string, string>();
  for (const v of fn.values() as AnyValue[]) {
    const k = v.kind;
    if (v.hasResult && v.type === undefined && k !== 'arg') out.push(`${at(v)}: no type`);
    if (k === 'arg' && ARG_TYPE.get(v) === undefined) out.push(`${at(v)}: a block parameter without a type`);
    const sig = NUMERIC.has(k) ? SIGS.get(k) : undefined;
    if (sig) sig.params.forEach((t, i) => operand(v, i, t));
    else if (LOAD_KINDS.has(k) || STORE_KINDS.has(k) || V128_ACCESS_KINDS.has(k)) {
      operand(v, 0, ADDR);
      if (STORE_KINDS.has(k)) operand(v, 1, SIGS.get(k)!.params[1]);
      else if (v.args.length === 2) operand(v, 1, 'v128'); // v128.store, v128.store_lane, v128.load_lane
    } else if (OPERANDS[k]) OPERANDS[k].forEach((t, i) => operand(v, i, t));
    switch (k) {
      case 'select':
        if (v.args[0].type !== v.args[1].type) out.push(`${at(v)}: selects between ${v.args[0].type} and ${v.args[1].type}`);
        operand(v, 2, 'i32');
        break;
      case 'global.get':
      case 'global.set': {
        const g = meta.globals?.[v.attrs.global];
        if (meta.globals && !g) out.push(`${at(v)}: no global ${v.attrs.global}`);
        else if (g && k === 'global.get' && v.attrs.ty !== g.type) out.push(`${at(v)}: global ${v.attrs.global} is ${g.type}, not ${v.attrs.ty}`);
        else if (g && k === 'global.set') operand(v, 0, g.type);
        break;
      }
      case 'tail.call':
      case 'call': {
        const t = meta.funcTypes?.[v.attrs.func];
        if (meta.funcTypes && !t) out.push(`${at(v)}: no function ${v.attrs.func}`);
        else if (t) call(v, t.params, v.args, t.results);
        break;
      }
      case 'tail.call_indirect':
      case 'tail.goto': // goto.ts
      case 'call_indirect': {
        operand(v, v.args.length - 1, ADDR);
        const t = meta.types?.[v.attrs.sig];
        if (meta.types && !t) out.push(`${at(v)}: no type ${v.attrs.sig}`);
        else if (t) call(v, t.params, v.args.slice(0, -1), t.results);
        break;
      }
      case 'stack.slot':
      case 'frame.leave':
        if (v.args[0].kind !== 'frame.enter') out.push(`${at(v)}: operand 0 is ${v.args[0].ref} (${v.args[0].kind}), not a frame.enter`);
        if (k === 'stack.slot') {
          if (!(Number.isInteger(v.attrs.size) && v.attrs.size >= 0)) out.push(`${at(v)}: size ${v.attrs.size} is not a size`);
          if (!isPow2(v.attrs.align)) out.push(`${at(v)}: align ${v.attrs.align} is not a power of 2`);
        }
        break;
      case 'global.addr': {
        if (!(Number.isInteger(v.attrs.size) && v.attrs.size >= 0)) out.push(`${at(v)}: size ${v.attrs.size} is not a size`);
        const key = `${v.attrs.addr >>> 0}/${v.attrs.size}`;
        const seen = symbols.get(v.attrs.sym);
        if (seen !== undefined && seen !== key) out.push(`${at(v)}: symbol ${v.attrs.sym} at two places (${seen}, ${key})`);
        symbols.set(v.attrs.sym, key);
        break;
      }
      case 'ref.func':
      case 'func.addr':
        if (meta.funcTypes && !meta.funcTypes[v.attrs.func]) out.push(`${at(v)}: no function ${v.attrs.func}`);
        if (k === 'func.addr' && !(Number.isInteger(v.attrs.index) && v.attrs.index >= 0)) out.push(`${at(v)}: index ${v.attrs.index} is not a table index`);
        break;
      case 'br':
      case 'switch':
        if (v.own[0].type !== 'i32') out.push(`${at(v)}: its condition is ${v.own[0].type}, not i32`);
        break;
      case 'ret': {
        const rs: readonly string[] | undefined = fn.meta.results;
        if (rs && (v.args.length !== rs.length || v.args.some((a: AnyValue, i: number) => a.type !== rs[i])))
          out.push(`${at(v)}: returns [${v.args.map((a: AnyValue) => a.type).join(' ')}], the function returns [${rs.join(' ')}]`);
        break;
      }
    }
    if (v.op.terminator && v.edges)
      for (const e of v.edges as { block: Block<any>; args: AnyValue[] }[]) {
        const ps = e.block.params as AnyValue[];
        if (ps.length !== e.args.length) out.push(`${at(v)}: passes ${e.args.length} arguments to ${e.block.name}, which has ${ps.length} parameters`);
        else e.args.forEach((a, i) => a.type !== ps[i].type && out.push(`${at(v)}: passes ${a.type} to ${e.block.name}'s parameter ${i}, a ${ps[i].type}`));
      }
  }
  return out;
}

/** mid's verifier, as a pass: throws with every problem of a function */
export const verifyMid = tk
  .pass('verify-mid')
  .doc({ summary: "mid's types, frames and facts" })
  .run(fn => {
    const p = midProblems(fn);
    if (p.length) throw new Error(`verify-mid: ${fn.name}: ${p.length} problem${p.length > 1 ? 's' : ''}\n  ${p.join('\n  ')}`);
  });
