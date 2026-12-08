// lower.ts — tjs to mid: the second of tjs's two stages, and a mechanical one. Every decision about types was made when
// ign was translated to tjs (speculate.ts) and every check that could be removed was removed on tjs (checks.ts); here
// each tjs op becomes a fixed sequence of mid ops:
//
//   int32 ops            the mid op of the same name (int32_add: i32.add, int32_lt: i32.lt_s, …); bit is an i32, 0 or 1
//   checked ops          the mid op, and for each check the op still makes, a test that branches to the function's
//                        `bail` block when it fails (CHECK_TESTS)
//   frame_state          nothing: in step 3 a failed check restarts the call in the interpreter, which needs no state
//                        from compiled code. Step 10 lowers it to the side exit's values.
//   call_int32           a direct call
//
// `bail` is `unreachable`: compiled code traps where tjs's eval throws Deopt. The caller catches the trap and makes the
// call again on the interpreter (runtime.ts), which is sound because compiled functions have no effects.
//
// `lowerIntegers` is the whole path, ign to mid: speculate, eliminate checks, lower.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Mid, typedParams } from '@go-go-golems/ctk-mid';
import type { MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import type { IgnIR } from './ir.ts';
import { checkElimination } from './checks.ts';
import { speculate } from './speculate.ts';
import { ARITH, INT32_MIN, checksOf } from './tjs.ts';
import type { CheckKind, TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** the mid op of each plain tjs op */
const MID: Record<string, string> = {
  int32_add: 'i32.add',
  int32_sub: 'i32.sub',
  int32_mul: 'i32.mul',
  int32_div: 'i32.div_s',
  int32_mod: 'i32.rem_s',
  int32_shr_logical: 'i32.shr_u',
  int32_and: 'i32.and',
  int32_or: 'i32.or',
  int32_xor: 'i32.xor',
  int32_shl: 'i32.shl',
  int32_sar: 'i32.shr_s',
  int32_eq: 'i32.eq',
  int32_lt: 'i32.lt_s',
  int32_le: 'i32.le_s',
  int32_gt: 'i32.gt_s',
  int32_ge: 'i32.ge_s',
};

/**
 * For each checked op: its checks, as mid conditions that are non-zero when the check fails. A check is `before` the
 * operation (it would make the machine instruction trap) or `after` it (it reads the result r).
 */
const CHECK_TESTS: Record<string, Partial<Record<CheckKind, { when: 'before' | 'after'; test: (b: B, x: V, y: V, r: V) => V }>>> = {
  checked_int32_add: {
    // the sum overflowed when both operands differ in sign from it
    overflow: { when: 'after', test: (b, x, y, r) => b['i32.lt_s'](b['i32.and'](b['i32.xor'](x, r), b['i32.xor'](y, r)), b['i32.const'](0)) },
  },
  checked_int32_sub: {
    // the difference overflowed when the operands differ in sign and the result's sign is not the left one's
    overflow: { when: 'after', test: (b, x, y, r) => b['i32.lt_s'](b['i32.and'](b['i32.xor'](x, y), b['i32.xor'](x, r)), b['i32.const'](0)) },
  },
  checked_int32_mul: {
    overflow: { when: 'after', test: (b, x, y, r) => b['i64.ne'](b['i64.extend_i32_s'](r), b['i64.mul'](b['i64.extend_i32_s'](x), b['i64.extend_i32_s'](y))) },
    minus_zero: { when: 'after', test: (b, x, y, r) => b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](b['i32.or'](x, y), b['i32.const'](0))) },
  },
  checked_int32_div: {
    zero: { when: 'before', test: (b, _x, y) => b['i32.eqz'](y) },
    overflow: { when: 'before', test: (b, x, y) => b['i32.and'](b['i32.eq'](x, b['i32.const'](INT32_MIN)), b['i32.eq'](y, b['i32.const'](-1))) },
    minus_zero: { when: 'before', test: (b, x, y) => b['i32.and'](b['i32.eqz'](x), b['i32.lt_s'](y, b['i32.const'](0))) },
    remainder: { when: 'after', test: (b, x, y, r) => b['i32.ne'](b['i32.mul'](r, y), x) },
  },
  checked_int32_mod: {
    zero: { when: 'before', test: (b, _x, y) => b['i32.eqz'](y) },
    minus_zero: { when: 'after', test: (b, x, _y, r) => b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](x, b['i32.const'](0))) },
  },
  checked_int32_neg: {
    minus_zero: { when: 'before', test: (b, x) => b['i32.eqz'](x) },
    overflow: { when: 'before', test: (b, x) => b['i32.eq'](x, b['i32.const'](INT32_MIN)) },
  },
  checked_int32_shr_logical: {
    unsigned: { when: 'after', test: (b, _x, _y, r) => b['i32.lt_s'](r, b['i32.const'](0)) },
  },
};

export interface Lowered {
  /** the mid module: function i is `names[i]`, of type (i32 × its parameters) -> i32 */
  ir: ModuleOf<MidIR>;
  /** the module description the backends take beside the IR: one exported function per compiled function */
  shell: WasmModule;
  names: string[];
  /** the ign functions that were not compiled, and why */
  rejected: Map<string, string>;
  /** the tjs module the mid came from */
  tjs: ModuleOf<TjsIR>;
}

export interface LowerOptions {
  /** remove the checks tjs's facts make impossible (checks.ts); default on */
  eliminate?: boolean;
}

/** ign to mid for every integer function of the module: speculate, eliminate checks, lower. */
export function lowerIntegers(module: ModuleOf<IgnIR>, opts: LowerOptions = {}): Lowered {
  const { tjs, rejected } = speculate(module);
  if (opts.eliminate !== false) tjs.apply(checkElimination);
  return { ...lowerTjs(tjs), rejected, tjs };
}

/** tjs to mid: one exported mid function per tjs function. */
export function lowerTjs(tjs: ModuleOf<TjsIR>): { ir: ModuleOf<MidIR>; shell: WasmModule; names: string[] } {
  const names = tjs.fns.map(f => f.name);
  const index = new Map(names.map((n, i) => [n, i]));
  const arity = (n: string) => tjs.fn(n).params.length;
  // one function type per arity
  const arities = [...new Set(names.map(arity))];
  const types = arities.map(a => ({ params: new Array(a).fill('i32'), results: ['i32'] }) as { params: 'i32'[]; results: 'i32'[] });
  const ir = Mid.module();
  const meta: ModuleMeta = { fnNames: names, funcTypes: names.map(n => types[arities.indexOf(arity(n))]), types, imports: 0, globals: [], tables: [] };
  Object.assign(ir.meta, meta);
  for (const n of names) lowerFunction(ir, tjs.fn(n), index);
  const shell: WasmModule = {
    types,
    imports: [],
    funcs: names.map(n => arities.indexOf(arity(n))),
    tables: [],
    tags: [],
    mems: [],
    globals: [],
    exports: names.map((n, i) => ({ name: n, kind: 'func', index: i })),
    start: null,
    elems: [],
    datas: [],
    codes: names.map(n => ({ type: arities.indexOf(arity(n)), locals: [], body: [] })),
    dataCount: null,
    names: new Map(names.map((n, i) => [i, n])),
    customs: [],
  } as WasmModule;
  return { ir, shell, names };
}

function lowerFunction(ir: ModuleOf<MidIR>, f: AnyFn, index: Map<string, number>): void {
  const n = f.params.length;
  const fn = ir.fn(f.name, new Array(n).fill(null), (b0: unknown, ...params: V[]) => {
    const b = b0 as B;
    const out = new Map<V, V>();
    (f.params as V[]).forEach((p, i) => out.set(p, params[i]));
    const { rpo } = tk.std.depthFirst(f);
    // a mid block for each tjs block, with its parameters; the tjs entry is the mid entry
    const start = new Map<Block, Block>();
    for (const blk of rpo as Block[]) {
      const m = blk === f.entry ? (b.current as Block) : (b.block(blk.name) as Block);
      start.set(blk, m);
      const ps = typedParams(b, m, (blk.params as V[]).map(() => 'i32'));
      (blk.params as V[]).forEach((p, i) => out.set(p, ps[i]));
    }
    let bail: Block | null = null;
    let conts = 0;
    /** leave for the bail block when `cond` is not zero; building goes on in a new block */
    const bailIf = (cond: V): void => {
      bail ??= b.block('bail') as Block;
      const cont = b.block(`ok${++conts}`) as Block;
      b.br(cond, bail.to(), cont.to());
      b.at(cont);
    };
    const of = (v: V): V => {
      const r = out.get(v);
      if (!r) throw new Error(`${f.name}: ${v.kind} has no mid value`);
      return r;
    };
    const edge = (e: { block: Block; args: V[] }) => start.get(e.block)!.to(...e.args.map(of));
    for (const blk of rpo as Block[]) {
      b.at(start.get(blk)!);
      for (const v of blk.values() as V[]) {
        const k = v.kind;
        if (k === 'arg' || k === 'frame_state') continue;
        b.origin(v);
        if (v.loc) b.loc(v.loc.where, v.loc.text);
        let r: V | undefined;
        if (k in ARITH) {
          // a checked op: its operands, without the frame state
          const [x, y] = (v.args as V[]).slice(0, ARITH[k].arity).map(of);
          const tests = CHECK_TESTS[k];
          const checks = checksOf(v);
          for (const c of checks) if (tests[c]!.when === 'before') bailIf(tests[c]!.test(b, x, y, x));
          r = k === 'checked_int32_mul' ? b['i32.wrap_i64'](b['i64.mul'](b['i64.extend_i32_s'](x), b['i64.extend_i32_s'](y))) : k === 'checked_int32_neg' ? b['i32.sub'](b['i32.const'](0), x) : b[MID[ARITH[k].plain]](x, y);
          for (const c of checks) if (tests[c]!.when === 'after') bailIf(tests[c]!.test(b, x, y, r!));
        } else if (k === 'int32_constant') r = b['i32.const'](v.attrs.value);
        else if (k === 'int32_neg') r = b['i32.sub'](b['i32.const'](0), of(v.args[0]));
        else if (k in MID) r = b[MID[k]](of(v.args[0]), of(v.args[1]));
        else if (k === 'bit_not') r = b['i32.eqz'](of(v.args[0]));
        else if (k === 'int32_to_bit') r = b['i32.ne'](of(v.args[0]), b['i32.const'](0));
        else if (k === 'call_int32') r = b.call(...(v.args as V[]).map(of), { func: index.get(v.attrs.target)!, ty: 'i32' });
        else if (k === 'jump') b.jump(edge(v.edges[0]));
        else if (k === 'br') b.br(of(v.own[0]), edge(v.edges[0]), edge(v.edges[1]));
        else if (k === 'ret') b.ret(of(v.own[0]));
        else throw new Error(`${f.name}: no mid lowering for tjs op ${k}`);
        if (r) out.set(v, r);
      }
    }
    b.origin();
    b.loc(null);
    if (bail) b.at(bail).unreachable();
  });
  fn.meta.index = index.get(f.name);
  fn.meta.params = new Array(n).fill('i32');
  fn.meta.results = ['i32'];
  fn.meta.locals = [];
}
