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
// Where it applies: a function with one integer result (or none, without accumulators), and no frame: nothing in the
// caller's frame can be referred to by the callee, so an iteration may reuse the activation. A return site is a block
// that ends in `ret x`, or jumps with x to a block that only returns its parameter; the call must be the last value
// with an effect in its block. A program that would exhaust the call stack may now finish, which Wasm leaves to the
// implementation.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { typedParams } from '../ir.ts';
import type { MidType } from '../ir.ts';
import { edgesOf } from './util.ts';
import type { AnyBlock, AnyFn, V } from './util.ts';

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
  // (a function's `param` values belong to no block)
  params.forEach((p, i) => p.replaceUses(hp[i]!));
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
  return true;
}

/** whether x is computed from c (through pure values and block parameters of its own block) */
function dependsOn(x: V, c: V, depth = 0): boolean {
  if (x === c) return true;
  if (depth > 32 || x.block !== c.block || !x.pure) return x === c;
  return (x.args as V[]).some(y => dependsOn(y, c, depth + 1));
}

export const tre = tk
  .pass('tre')
  .about('tail calls to the function itself become jumps to its start, sums with an accumulator')
  .run(fn => void treFunction(fn as AnyFn));
