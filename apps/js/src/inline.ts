// inline.ts — inlining of hot calls in tjs (CTK-JS-017 design-doc/01 §3.2, D4): a direct call a profile saw run often
// (call_direct `hot`, whole.ts) is replaced by a copy of its callee's tjs, before the property accesses are lowered, so
// that what the callee does to the objects it is given is still named operations with keys (§4's virtual objects).
//
//   which calls     a `hot` call_direct of a callee with a direct entry, at most MAX_CALLEE bytes of bytecode (V8's
//                   max_inlined_bytecode_size, the same bytecode), while the caller's inlined bytecode stays within
//                   MAX_CUMULATIVE (max_inlined_bytecode_size_cumulative; a callee's own inlined calls count with it);
//                   never a call of a function of the caller's strongly connected component of the call graph
//                   (recursion), of a callee with an exception handler (catch_branch: its throwing ops would go to the
//                   caller's propagation), or in a block that ends with catch_branch
//   order           callees first (the call graph's strongly connected components), so that a callee is copied with
//                   the calls it inlined itself
//   what is copied  the callee's whole function: its speculative region, its resume blocks and its generic region
//                   (CTK-JS-012 §5.9), each block renamed, each bailout state's `to` with it. The callee's parameters
//                   are the call's arguments (closure, receiver, the declared ones at their representations)
//   returns         a `ret` of the speculative region jumps to the block that continues after the call (its parameter
//                   the call's value; with one such `ret`, no parameter: the value is used directly). A `ret` of the
//                   generic region continues in the caller's generic region after the call: the call's `resume` block,
//                   with the values of its bailout state and the returned value in the call's place. A bailout inside
//                   the copy thus never comes back to the speculative region: the invocation goes on generically, as one
//                   that bails out in its own body does (and the continuation's only predecessors are speculative:
//                   an object the callee returns reaches the caller through it alone, §4)
//   throws          a `throw` of the copy leaves the caller with the exception, as it would leave the callee and then a
//                   caller without a handler
//   caches          each copy of an IC site is a value of its own, which compileWhole gives entries of its own
//
// After a function's calls are copied, the bailout states of its hot calls not inlined go (their resume blocks with
// them), the blocks no longer reached go, and simplify() folds the conversions a copy makes redundant (an untag of a
// value the caller had untagged).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block as TkBlock, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { HOT } from './narrow.ts';
import { ARG_REP } from './tjs.ts';
import type { Rep, TjsIR } from './tjs.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;
type B = AnyBuilder & Record<string, any>;

/** the largest callee inlined, in bytes of bytecode (V8 12.4's max_inlined_bytecode_size) */
export const MAX_CALLEE = 460;
/** the most bytecode inlined into one function, its callees' own inlined calls included (V8's
 * max_inlined_bytecode_size_cumulative) */
export const MAX_CUMULATIVE = 920;

export interface InlineStats {
  /** calls copied */
  calls: number;
  /** hot calls left as calls, by why */
  refused: Map<string, number>;
  /** bytecode bytes inlined, all functions */
  bytes: number;
}

const edgesOf = (t: V | null | undefined): { block: Block; args: V[] }[] => (t?.edges ?? []) as { block: Block; args: V[] }[];

/** the resume blocks a block's bailout states name */
const resumesOf = (f: AnyFn, blk: Block): Block[] => (blk.values() as V[]).filter(v => v.kind === 'bailout_state').map(s => f.block(s.attrs.to as string) as Block);

/** a function's blocks reached from its entry through edges and through bailout states (to their resume blocks), in
 * reverse postorder: a value comes before its uses */
export function extendedOrder(f: AnyFn): Block[] {
  const seen = new Set<Block>();
  const post: Block[] = [];
  const visit = (b0: Block): void => {
    // iterative DFS
    const stack: [Block, Block[], number][] = [[b0, [...edgesOf(b0.terminator as V).map(e => e.block), ...resumesOf(f, b0)], 0]];
    seen.add(b0);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const [blk, succs, i] = top;
      if (i < succs.length) {
        top[2]++;
        const s = succs[i]!;
        if (!seen.has(s)) {
          seen.add(s);
          stack.push([s, [...edgesOf(s.terminator as V).map(e => e.block), ...resumesOf(f, s)], 0]);
        }
      } else {
        post.push(blk);
        stack.pop();
      }
    }
  };
  visit(f.entry as Block);
  return post.reverse();
}

/** the blocks the entry reaches through edges alone: the speculative region (and the cold blocks its edges reach, such
 * as a call's generic fallback) */
const reachedByEdges = (f: AnyFn): Set<Block> => new Set(tk.std.depthFirst(f).rpo as Block[]);

let copies = 0;

/** the bailout state after a hot call (whole.ts), in the call's block */
function stateAfter(c: V): V | null {
  const to = c.attrs.resume as string | undefined;
  if (!to) return null;
  return ((c.block as Block).values() as V[]).find(v => v.kind === 'bailout_state' && v.attrs.to === to) ?? null;
}

/** Replace the call c in f by a copy of g (see the file's header). */
function copyInto(f: AnyFn, c: V, g: AnyFn): void {
  const n = ++copies;
  const B = c.block as Block;
  const state = stateAfter(c);
  const order = extendedOrder(g);
  const hot = reachedByEdges(g);
  const blocks = new Map<Block, Block>();
  let last = B;
  for (const blk of order) {
    const nb = f.addBlock(`${g.name}:${blk.name}.i${n}`, { after: last }) as Block;
    if (COLD.has(blk)) COLD.set(nb, true);
    blocks.set(blk, nb);
    last = nb;
  }
  const rets = order.filter(blk => hot.has(blk) && (blk.terminator as V | null)?.kind === 'ret');
  const K = f.addBlock(`${B.name}.r${n}`, { after: last }) as Block;
  const values = new Map<V, V>();
  const map = (x: V): V => {
    const r = values.get(x);
    if (!r) throw new Error(`inline ${g.name} into ${f.name}: ${x.ref} (${x.kind}) has no copy`);
    return r;
  };
  const args = c.args as V[];
  (g.params as V[]).forEach((p, i) => values.set(p, args[i]!));
  // with more than one speculative `ret`, the call's value is the continuation's parameter
  let result: V | null = null;
  if (rets.length !== 1) {
    const [r] = (f.builder(K) as B).params(K, 1) as V[];
    ARG_REP.set(r, c.rep as Rep);
    result = r;
  }
  for (const blk of order) {
    const nb = blocks.get(blk)!;
    const ps = (f.builder(nb) as B).params(nb, blk.params.length) as V[];
    (blk.params as V[]).forEach((p, i) => {
      ARG_REP.set(ps[i]!, ARG_REP.get(p));
      values.set(p, ps[i]!);
    });
  }
  const rename = (name: string): string => blocks.get(g.block(name) as Block)!.name;
  for (const blk of order) {
    const b = f.builder(blocks.get(blk)!) as B;
    for (const v of blk.values() as V[]) {
      if (v.kind === 'arg') continue;
      if (v.kind === 'param') {
        values.set(v, args[v.attrs.index as number]!);
        continue;
      }
      b.loc(v.loc?.where ?? null, v.loc?.text);
      b.origin(v);
      if (!v.op.terminator) {
        const attrs: Record<string, unknown> = { ...v.attrs };
        if (v.kind === 'bailout_state') attrs['to'] = rename(attrs['to'] as string);
        if (v.kind === 'call_direct' && attrs['resume'] !== undefined) attrs['resume'] = rename(attrs['resume'] as string);
        const xs = (v.args as V[]).map(map);
        values.set(v, Object.keys(attrs).length ? b[v.kind](...xs, attrs) : b[v.kind](...xs));
        continue;
      }
      const edge = (e: { block: Block; args: V[] }) => blocks.get(e.block)!.to(...e.args.map(map));
      const own = ((v.own as V[]) ?? []).map(map);
      const es = edgesOf(v);
      if (v.kind === 'jump') b.jump(edge(es[0]!));
      else if (v.kind === 'br') b.br(own[0], edge(es[0]!), edge(es[1]!));
      else if (v.kind === 'switch') b.switch(own[0], (v.attrs.cases as unknown[]).map((k, i) => [k, edge(es[i]!)]), edge(es[es.length - 1]!));
      else if (v.kind === 'throw' || v.kind === 'deopt') b.branch(v.kind, own, []);
      else if (v.kind === 'map_dispatch') b.branch(v.kind, own, es.map(edge), { ...v.attrs });
      else if (v.kind === 'ret') {
        const x = map((v.args as V[])[0]!);
        if (hot.has(blk)) {
          if (result) b.jump(K.to(x));
          else {
            result = x;
            b.jump(K.to());
          }
        } else {
          // the generic region's return: the caller's generic region after the call, with the op's value made of the
          // returned one (a construction's: the result when it is an object, else the new object)
          const sa = state!.args as V[];
          const last = sa[sa.length - 1]!;
          const value = last === c ? x : last.kind === 'construct_result' && (last.args as V[])[0] === c ? b.construct_result(x, (last.args as V[])[1]) : last;
          b.jump((f.block(c.attrs.resume as string) as Block).to(...sa.slice(0, -1), value));
        }
      } else throw new Error(`inline ${g.name} into ${f.name}: a ${v.kind} terminator`);
    }
  }
  // the call's block split: what follows the call (its bailout state after it, the terminator) moves to K
  const vs = B.values() as V[];
  for (const v of vs.slice(vs.indexOf(c) + 1)) v.moveTo(K);
  state?.erase();
  if (!result) throw new Error(`inline ${g.name} into ${f.name}: no value returned`);
  c.replaceUses(result);
  c.erase();
  (f.builder(B) as B).jump(blocks.get(g.entry as Block)!.to());
}

/** whether g can be copied (whatever the call) */
function copyable(g: AnyFn): string | null {
  if (!g.meta.direct) return 'no direct entry';
  for (const v of g.values() as V[]) if (v.kind === 'catch_branch' || v.kind === 'take_exception' || v.kind === 'raise') return 'an exception handler';
  return null;
}

/** the functions in callee-first order, and those on a cycle of the call graph (through hot direct calls) */
function calleesFirst(fns: AnyFn[], byName: Map<string, AnyFn>): { order: AnyFn[]; component: Map<AnyFn, number> } {
  const callees = new Map<AnyFn, AnyFn[]>();
  for (const f of fns) {
    const out = new Set<AnyFn>();
    for (const v of f.values('call_direct') as V[]) if (v.attrs.hot && byName.has(v.attrs.target as string)) out.add(byName.get(v.attrs.target as string)!);
    callees.set(f, [...out]);
  }
  const comps = tk.std.scc(tk.view.graph({ nodes: fns, succ: (f: AnyFn) => callees.get(f)! })) as AnyFn[][];
  const component = new Map<AnyFn, number>();
  comps.forEach((c, i) => c.forEach(f => component.set(f, i)));
  return { order: comps.flat(), component };
}

/** Inline the hot calls of a program's tjs (see the file's header). */
/** Inline the hot calls of every function (see the file's header). `entered`: how often training entered a function,
 * when calls into functions entered fewer than HOT times are to stay calls (an engine that tiers up on entry alone) */
export function inlineHotCalls(tjs: ModuleOf<TjsIR>, opts: { maxCallee?: number; maxCumulative?: number; entered?: (fn: string) => number } = {}): InlineStats {
  copies = 0;
  const maxCallee = opts.maxCallee ?? MAX_CALLEE;
  const maxCumulative = opts.maxCumulative ?? MAX_CUMULATIVE;
  const fns = tjs.fns as AnyFn[];
  const byName = new Map(fns.map(f => [f.name, f]));
  const { order, component } = calleesFirst(fns, byName);
  const stats: InlineStats = { calls: 0, refused: new Map(), bytes: 0 };
  const refuse = (why: string): void => void stats.refused.set(why, (stats.refused.get(why) ?? 0) + 1);
  const inlined = new Map<AnyFn, number>();
  for (const f of order) {
    let used = 0;
    const sites = (f.values('call_direct') as V[]).filter(v => v.attrs.hot);
    for (const c of sites) {
      const g = byName.get(c.attrs.target as string);
      if (!g) continue;
      const why =
        component.get(g) === component.get(f) ? 'recursive'
        : opts.entered && opts.entered(f.name) < HOT ? 'caller entered rarely'
        : copyable(g) ?? ((c.block as Block).terminator?.kind === 'catch_branch' ? 'inside a handler' : null)
          ?? (stateAfter(c) ? null : 'no generic continuation')
          ?? ((g.meta.bytecodeSize as number) > maxCallee ? 'callee too large' : null)
          ?? (used + (g.meta.bytecodeSize as number) + (inlined.get(g) ?? 0) > maxCumulative ? 'caller budget spent' : null);
      if (why) {
        refuse(why);
        continue;
      }
      used += (g.meta.bytecodeSize as number) + (inlined.get(g) ?? 0);
      copyInto(f, c, g);
      stats.calls++;
    }
    inlined.set(f, used);
    stats.bytes += used;
    // the bailout states after the hot calls left as calls
    for (const c of f.values('call_direct') as V[]) {
      if (c.attrs.resume === undefined) continue;
      stateAfter(c)?.erase();
      c.setAttr('resume', undefined);
    }
    simplify(f);
  }
  return stats;
}

/** remove the blocks reached neither through edges nor through bailout states */
export function removeUnreached(f: AnyFn): void {
  const order = extendedOrder(f);
  if (order.length === f.blocks.length) return;
  const live = new Set(order);
  const dead = (f.blocks as Block[]).filter(x => !live.has(x));
  // values of dead blocks used only by dead blocks
  f.removeBlocks(dead);
  f.orderBlocks([...order]);
}

/** the conversions whose operand is the conversion back: x unboxed again (a copy's guard of an argument the caller had
 * unboxed), and the boxes, conversions and constants nothing uses */
const PURE = new Set([
  'int32_to_tagged', 'float64_to_tagged', 'bit_to_tagged', 'int32_to_float64', 'uint32_to_float64', 'float64_to_int32', 'int32_to_bit', 'float64_to_bit', 'bit_not',
  'int32_constant', 'float64_constant', 'bit_constant', 'tagged_constant', 'oddball_constant', 'string_constant', 'bailout_state', 'number_to_float64',
  'int32_add', 'int32_sub', 'int32_mul', 'int32_and', 'int32_or', 'int32_xor', 'int32_shl', 'int32_sar', 'int32_shr_logical', 'int32_neg',
  'int32_eq', 'int32_lt', 'int32_le', 'int32_gt', 'int32_ge', 'float64_add', 'float64_sub', 'float64_mul', 'float64_div', 'float64_neg',
  'float64_eq', 'float64_lt', 'float64_le', 'float64_gt', 'float64_ge', 'closure_is', 'load_context_slot', 'construct_result',
]);

/** the ops whose value is never an object */
const NOT_OBJECTS = new Set(['oddball_constant', 'tagged_constant', 'string_constant', 'int32_to_tagged', 'float64_to_tagged', 'bit_to_tagged']);
/** builtins without an effect a program can see, whose value a copy may not use: a closure's context (a load), a
 * sloppy function's receiver conversion (the global object, or a primitive's wrapper: a new object nothing holds) */
const UNUSED_CALLS = new Set(['FunctionContext', 'ConvertReceiver']);

export function simplify(f: AnyFn): void {
  const erased = new Set<V>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const v of f.values() as V[]) {
      if (erased.has(v)) continue;
      const x = (v.args as V[])[0];
      let r: V | null = null;
      const before = (make: (b: B) => V): V => {
        const b = f.builder(v) as B;
        b.loc(v.loc?.where ?? null, v.loc?.text);
        return make(b);
      };
      if (x) {
        const k = v.kind;
        const y = (x.args as V[])[0];
        if (k === 'untag_int32' && x.kind === 'int32_to_tagged') r = y!;
        else if ((k === 'untag_float64' || k === 'number_to_float64' || k === 'to_float64') && x.kind === 'float64_to_tagged') r = y!;
        else if ((k === 'untag_float64' || k === 'number_to_float64' || k === 'to_float64') && x.kind === 'int32_to_tagged') r = before(b => b.int32_to_float64(y));
        else if ((k === 'untag_bit' || k === 'generic_to_boolean') && x.kind === 'bit_to_tagged') r = y!;
        else if ((k === 'checked_float64_to_int32' || k === 'float64_to_int32') && x.kind === 'int32_to_float64') r = y!;
        // a construction whose constructor returned no object (a copy's `return undefined`): the new object
        else if (k === 'construct_result' && NOT_OBJECTS.has(x.kind)) r = (v.args as V[])[1]!;
        // a sloppy function's receiver conversion of an object it was given new
        else if (k === 'runtime_call' && v.attrs.builtin === 'ConvertReceiver' && (x.kind === 'new_receiver' || x.kind === 'empty_object')) r = x;
      }
      if (r) {
        v.replaceUses(r);
        v.erase();
        erased.add(v);
        changed = true;
      } else if ((PURE.has(v.kind) || (v.kind === 'runtime_call' && UNUSED_CALLS.has(v.attrs.builtin as string))) && v.uses.length === 0) {
        v.erase();
        erased.add(v);
        changed = true;
      }
    }
  }
  removeUnreached(f);
}
