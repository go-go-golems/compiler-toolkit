// tre.ts — accumulator recursion elimination (C3), as LLVM's tail recursion elimination does it: in a function whose
// returns have the form `return X + f(args)` (f itself, the call in tail position but for the add, and for constants
// added after it, which can as well be added before it), the call becomes a
// jump back to the start with the parameters replaced, and X is added to an accumulator that every other return adds
// to its value. `fib(k) = k < 2 ? k : fib(k - 1) + fib(k - 2)` then makes one call per level instead of two:
//
//   acc = 0
//   loop L
//     return acc + (k < 2 ? k : (acc = acc + fib(k - 1); t = k - 2; k = t; br L))
//
// Exact: integer addition wraps, so it is associative (acc + (X + f(a)) = (acc + X) + f(a)), and the order of evaluation
// is kept (X, then the arguments, then the body of f, which the jump starts again with the arguments as parameters).
// Only functions without a frame (no shadow stack: nothing of the caller's activation can be referred to by the callee)
// and with one i32 or i64 result. A tail position is the value of a `return`, the last expression of a `seq` or of a
// typed `blk` in one, or an arm of a typed `if` in one. A program that would exhaust the call stack may now finish.

import type { FuncOut, ModuleOut } from './codegen.ts';
import { locOf } from './emit.ts';
import type { Node } from './wir.ts';
import { eraseOrphans } from './cse.ts';

function tails(v: Node, out: Node[] = []): Node[] {
  const t = (v.attrs as { type?: string }).type;
  if (v.kind === 'seq') return v.args.length ? tails(v.args[v.args.length - 1], out) : out;
  if (v.kind === 'blk' && t) return v.args.length ? tails(v.args[v.args.length - 1], out) : out;
  if (v.kind === 'if' && t) {
    tails(v.args[1], out);
    return tails(v.args[2], out);
  }
  out.push(v);
  return out;
}

function all(v: Node, kind: string, out: Node[] = []): Node[] {
  for (const a of v.args) all(a, kind, out);
  if (v.kind === kind) out.push(v);
  return out;
}

function maxLabel(v: Node): number {
  const l = (v.attrs as { label?: number }).label;
  return Math.max(typeof l === 'number' ? l : -1, ...v.args.map(maxLabel));
}

export function treFunction(f: FuncOut): boolean {
  if (f.frameLocal !== null || f.results.length !== 1) return false;
  const rt = f.results[0];
  if (rt !== 'i32' && rt !== 'i64') return false;
  const add = `${rt}.add`;
  const self = (v: Node) => v.kind === 'call' && (v.attrs as { func: number }).func === f.index;
  const returns = all(f.root, 'return').filter(r => r.args.length === 1);
  // a site: a sum whose last term that is not a constant is the call (constants after it can be added before it)
  const flat = (v: Node): Node[] => (v.kind === add ? [...flat(v.args[0]), ...flat(v.args[1])] : [v]);
  const konst = (v: Node) => v.kind === `${rt}.const`;
  const callAt = (ts: Node[]) => {
    let k = ts.length - 1;
    while (k >= 0 && konst(ts[k])) k--;
    return k >= 0 && self(ts[k]) && ts.length > 1 ? k : -1;
  };
  const sites = returns.flatMap(r => tails(r.args[0])).filter(t => t.kind === add && callAt(flat(t)) >= 0);
  if (!sites.length) return false;
  if (all(f.root, 'return').length !== returns.length) return false;

  f.locals.push(rt);
  const acc = f.params.length + f.locals.length - 1;
  const temps = f.params.map(t => {
    f.locals.push(t);
    return f.params.length + f.locals.length - 1;
  });
  const L = maxLabel(f.root) + 1;
  const at = (b: any, v: Node) => {
    const loc = locOf(v);
    b.loc(loc?.where ?? null, loc?.text);
  };
  for (const s of sites) {
    const ts = flat(s);
    const k = callAt(ts);
    const call = ts[k];
    const others = ts.filter((_, i) => i !== k);
    const args = [...call.args];
    const old = [...s.args];
    s.replaceWith((b: any) => {
      at(b, s);
      const x = others.reduce((a: Node, y: Node) => b[add](a, y));
      return b.seq(
        b['local.set'](b[add](b['local.get']({ local: acc }), x), { local: acc }),
        ...args.map((a, i) => b['local.set'](a, { local: temps[i] })),
        ...temps.map((t, i) => b['local.set'](b['local.get']({ local: t }), { local: i })),
        b.br({ label: L }),
      );
    });
    for (const a of old) eraseOrphans(a);
  }
  for (const r of returns) {
    const v = r.args[0];
    r.replaceWith((b: any) => {
      at(b, r);
      return b.return(b[add](b['local.get']({ local: acc }), v));
    });
  }
  // the new root reuses the old root's statements (a value cannot be an operand of its own replacement)
  const root = f.root;
  const stmts = [...root.args];
  const zero = rt === 'i32' ? 0 : 0n;
  f.root = root.replaceWith((b: any) => {
    at(b, root);
    return b.seq(b['local.set'](b[`${rt}.const`]({ value: zero }), { local: acc }), b.loop(b.seq(...stmts), { label: L, type: '' }), b.unreachable());
  });
  return true;
}

export function tre(m: ModuleOut): number {
  let n = 0;
  for (const f of m.funcs) if (treFunction(f)) n++;
  return n;
}
