// opt/tre.ts — tail recursion elimination on mid, with accumulators (design §7.1: ctk-c's tree tre.ts, ported to SSA;
// LLVM's tailcallelim does the same).
//
// A call of a function to itself whose result is returned at once (or that returns nothing and is followed by the
// return) is a jump back to the function's start with the call's arguments as the new parameters. A return of
// `X + f(args)` (f itself; X not computed from the call) is one too, with an accumulator: the start takes a sum as one
// more parameter (0 at the first entry), the jump passes `acc + X`, and every other return returns `acc + value`.
// `fib(k) = k < 2 ? k : fib(k - 1) + fib(k - 2)` then makes one call per level instead of two. Integer addition wraps,
// so it is associative and the accumulated sum is the original one; the order of evaluation is kept (X, the
// arguments and their effects all come before the call, which the jump stands for). The new sums carry no facts.
//
// With an accumulator and a small body (PEEL_MAX values), the first iteration runs as a copy before the loop (peeled, as
// ctk-c's tree pass did): there the accumulator is 0, so the copy's returns return their values as they are and its
// sites jump into the loop with X. The base case of a recursion is then tested before anything else, and a call that
// ends there pays for no accumulator (clang's fib has that shape too).
//
// Where it applies: a function with one integer result (or none, without accumulators), and no frame: nothing in the
// caller's frame can be referred to by the callee, so an iteration may reuse the activation. A return site is a block
// that ends in `ret x`, or jumps with x to a block that only returns its parameter; the call must be the last value
// with an effect in its block. A program that would exhaust the call stack may now finish, which Wasm leaves to the
// implementation.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { typedParams } from '../ir.ts';
import type { MidType } from '../ir.ts';
import { copyTerminator, copyValue, edgesOf, paramType } from './util.ts';
import type { AnyBlock, AnyFn, V } from './util.ts';

/** the largest function (values) whose first iteration is peeled */
export const PEEL_MAX = 48;

interface Site {
  /** the block that returns */
  P: AnyBlock;
  /** the call to itself */
  call: V;
  /** what is added to the call's result, or null */
  X: V | null;
}

/** the value a block returns: through `ret x`, or a jump to a block that only returns its parameter */
function returned(P: AnyBlock): { x: V | null; via: AnyBlock | null } | null {
  const t = P.terminator as V | null;
  if (!t) return null;
  if (t.kind === 'ret') return { x: (t.args as V[])[0] ?? null, via: null };
  if (t.kind !== 'jump') return null;
  const e = edgesOf(t)[0]!;
  const R = e.block;
  const vs = R.values() as V[];
  const rt = vs[vs.length - 1]!;
  if (rt.kind !== 'ret' || vs.length !== (R.params as V[]).length + 1) return null;
  const r = (rt.args as V[])[0];
  if (r === undefined) return { x: null, via: R };
  const j = (R.params as V[]).indexOf(r);
  return j < 0 ? null : { x: e.args[j]!, via: R };
}

/** tail calls to itself in fn become jumps; whether any did */
export function treFunction(fn: AnyFn): boolean {
  const results = (fn.meta.results as string[] | undefined) ?? [];
  if (results.length > 1) return false;
  const rt = results[0];
  const index = fn.meta.index as number;
  if ((fn.values() as V[]).some(v => v.kind === 'frame.enter')) return false;
  const self = (v: V | null): v is V => !!v && v.kind === 'call' && v.attrs.func === index;
  // the call is the last value with an effect in its block
  const last = (c: V): boolean => {
    const vs = c.block!.values() as V[];
    for (let i = vs.indexOf(c) + 1; i < vs.length - 1; i++) if (!vs[i]!.pure) return false;
    return true;
  };
  const add = rt === 'i32' || rt === 'i64' ? `${rt}.add` : null;
  const sites: Site[] = [];
  for (const P of fn.blocks as AnyBlock[]) {
    const r = returned(P);
    if (!r) continue;
    if (rt === undefined) {
      // a call returning nothing just before the return
      const vs = P.values() as V[];
      const c = [...vs].reverse().find(v => !v.pure && !v.op.terminator) ?? null;
      if (self(c) && last(c)) sites.push({ P, call: c, X: null });
      continue;
    }
    const x = r.x;
    if (!x || x.block !== P) continue;
    if (self(x) && last(x)) sites.push({ P, call: x, X: null });
    else if (add && x.kind === add && x.uses.length === 1) {
      const [a, b] = x.args as V[];
      for (const [c, X] of [[b, a], [a, b]] as [V, V][])
        if (self(c) && c.block === P && last(c) && X !== c && !dependsOn(X, c)) {
          sites.push({ P, call: c, X });
          break;
        }
    }
  }
  if (!sites.length) return false;
  const acc = sites.some(s => s.X);
  // a new entry block with the parameters; the old entry becomes the loop's header, its parameters block parameters
  const H = fn.entry as AnyBlock;
  const params = [...(fn.params as V[])];
  const E = fn.addBlock('tre.entry', { before: H });
  const eb = fn.builder(E) as unknown as AnyBuilder;
  const types = ((fn.meta.params as MidType[]) ?? []).slice();
  const hp = typedParams(fn.builder(H) as unknown as AnyBuilder, H, acc ? [...types, rt as MidType] : types);
  // (a function's `param` values belong to no block); an X that is a parameter is the iteration's, not the first's
  params.forEach((p, i) => p.replaceUses(hp[i]!));
  for (const s of sites) if (s.X && params.includes(s.X)) s.X = hp[params.indexOf(s.X)]!;
  const zero = acc ? (rt === 'i32' ? eb['i32.const'](0) : eb['i64.const'](0n)) : null;
  eb.jump(H.to(...params, ...(zero ? [zero] : [])));
  const a = acc ? hp[hp.length - 1]! : null;
  // the sites jump back
  for (const s of sites) {
    const t = s.P.terminator as V;
    const b = fn.builder(t) as unknown as AnyBuilder;
    const next = a ? (s.X ? b[add!](a, s.X) : a) : null;
    b.jump(H.to(...(s.call.args as V[]), ...(next ? [next] : [])));
    t.erase();
    const sum = s.X ? (s.call.uses as V[])[0]! : null;
    if (sum && !sum.uses.length) sum.erase();
    if (!s.call.uses.length) s.call.erase();
  }
  // every other return returns acc + its value
  if (a)
    for (const R of fn.blocks as AnyBlock[]) {
      const t = R.terminator as V | null;
      if (t?.kind !== 'ret') continue;
      const b = fn.builder(t) as unknown as AnyBuilder;
      b.ret(b[add!](a, (t.args as V[])[0]!));
      t.erase();
    }
  if (a && (fn.values() as V[]).length <= PEEL_MAX) peel(fn, E, H);
  return true;
}

/** blocks made by peeling so far, numbering their names */
let peeled = 0;

/**
 * The loop's first iteration as a copy of its blocks (every block but the entry E, which jumps to the header H): H's
 * parameters are E's arguments in the copy, and the copy's edges to H go to H itself.
 */
function peel(fn: AnyFn, E: AnyBlock, H: AnyBlock): void {
  const region = (tk.std.depthFirst(fn).rpo as AnyBlock[]).filter(b => b !== E);
  const jump = E.terminator as V;
  const init = edgesOf(jump)[0]!.args;
  const blocks = new Map<AnyBlock, AnyBlock>();
  let last = E;
  for (const B of region) {
    const C = fn.addBlock(`${B.name}.p${++peeled}`, { after: last });
    blocks.set(B, C);
    last = C;
  }
  const values = new Map<V, V>();
  const map = (x: V): V => values.get(x) ?? x;
  for (const B of region) {
    const ps = B.params as V[];
    if (B === H) ps.forEach((p, i) => values.set(p, init[i]!));
    else {
      const C = blocks.get(B)!;
      const cs = typedParams(fn.builder(C) as unknown as AnyBuilder, C, ps.map(p => paramType(p) as MidType));
      ps.forEach((p, i) => values.set(p, cs[i]!));
    }
  }
  const pending: [V, AnyBuilder][] = [];
  for (const B of region) {
    const b = fn.builder(blocks.get(B)!) as unknown as AnyBuilder;
    for (const v of B.values() as V[]) {
      if (v.kind === 'arg') continue;
      if (v.op.terminator) pending.push([v, b]);
      else values.set(v, copyValue(b, v, map));
    }
  }
  for (const [t, b] of pending) copyTerminator(b, t, blk => (blk === H ? H : blocks.get(blk)!), map);
  (fn.builder(jump) as unknown as AnyBuilder).jump(blocks.get(H)!.to());
  jump.erase();
}

/** whether x is computed from c (through pure values and block parameters of its own block) */
function dependsOn(x: V, c: V, depth = 0): boolean {
  if (x === c) return true;
  if (depth > 32 || x.block !== c.block || !x.pure) return x === c;
  return (x.args as V[]).some(y => dependsOn(y, c, depth + 1));
}

export const tre = tk
  .pass('tre')
  .doc({ summary: 'tail calls to the function itself become jumps to its start, sums with an accumulator' })
  .run(fn => void treFunction(fn as AnyFn));
