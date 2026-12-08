// named-bcm.ts — bounds-check merging for checked text addresses. Port of the workbench's `bcm` (src/typed/passes.ts).
//
// `caddr(r, p)` traps unless p <u capacity(r) and gives r + 2p. When one block computes several of them on the same
// receiver, with positions that are one base plus constant offsets (p = B + k, B possibly 0), checking the smallest
// and the largest position covers every position between: if B + kmin and B + kmax are both below the capacity, so is
// every B + k with kmin ≤ k ≤ kmax. (For a symbolic B this uses that a text's capacity is below 2^31 units, as its
// units occupy 2·capacity bytes of a 32-bit address space, so B + kmin + (kmax - kmin) cannot wrap. For constant
// positions, all ≥ 0, the largest suffices.)
//
// The group's first site checks the largest position and its second site the smallest, each rewritten as
// `caddr(r, p + Δ) - 2Δ` when its own position is not the one checked; every later site becomes the unchecked
// `r + (p << 1)`. The merged checks run before the original check of the largest position did, which changes only
// where the program traps, never whether it does: every caddr of a block runs whenever the block runs (no value
// operator evaluates its arguments conditionally), unless something traps first, and a trap ends the program. A group
// ends at anything that could break that or change a capacity: a call (it might not return), a store not provably
// inside a buffer's data, or `zero`.
//
// Linear forms are exact modulo 2^32 (add, sub, shifts and products by constants). A symbolic term names either a
// definition earlier in the same block (one execution per block execution, so equal names are equal values), a single
// definition of a literal, or a local the block never assigns.

import { stmtsOf, sweep, typeOf, type TypedBlock, type TypedFn, type TypedValue } from '../ir.ts';
import { reaching } from './analyses.ts';

type Lin = { t: Map<string, number>; k: number };
type Site = { v: TypedValue; s: TypedValue; k: number; symbolic: boolean };
/** keep: the site's own check is one of the group's; check: rewrite to check `check`; unchecked: r + 2p */
type Plan = { site: Site; mode: 'keep' | 'check' | 'unchecked'; check?: number };

export function bcmFn(f: TypedFn): boolean {
  const reach = f.get(reaching);
  const plan = new Map<TypedValue, Plan>();
  const isLit = (v: TypedValue) => v.kind === 'const';
  const add = (a: Lin, b: Lin, sign = 1): Lin => {
    const t = new Map(a.t);
    for (const [x, c] of b.t) t.set(x, ((t.get(x) ?? 0) + sign * c) | 0);
    return { t, k: (a.k + sign * b.k) | 0 };
  };
  const scale = (a: Lin, c: number): Lin => ({ t: new Map([...a.t].map(([x, y]) => [x, Math.imul(y, c)])), k: Math.imul(a.k, c) });
  const baseKey = (a: Lin) =>
    [...a.t]
      .filter(([, c]) => c !== 0)
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
      .map(([x, c]) => `${c}*${x}`)
      .join('+');
  for (const b of f.blocks as TypedBlock[]) {
    const stmts = stmtsOf(b);
    const index = new Map(stmts.map((s, i) => [s, i]));
    const assigned = new Set<number>();
    for (const s of stmts) if (s.kind === 'set') assigned.add(s.attrs.local);
    // a local read at statement s as a stable name within one execution of the block, or null
    const name = (s: TypedValue, l: number): { def?: TypedValue; key: string } | null => {
      const defs = reach.at(s, l);
      if (defs.length === 1 && typeof defs[0] !== 'string') {
        const d = defs[0];
        if (index.has(d) && index.get(d)! < index.get(s)!) return { def: d, key: d.ref };
        // a single definition of a literal is the same constant wherever it reaches
        if (isLit(d.args[0])) return { def: d, key: `=${d.ref}` };
      }
      if (!assigned.has(l)) return { key: `L${l}` };
      return null;
    };
    const lin = (s: TypedValue, v: TypedValue, depth = 0): Lin | null => {
      if (typeOf(v) === 'f32') return null;
      if (isLit(v)) return { t: new Map(), k: v.attrs.value | 0 };
      if (depth > 12) return null;
      if (v.kind === 'get') {
        const n = name(s, v.attrs.local);
        if (!n) return null;
        if (n.def) {
          const inner = lin(n.def, n.def.args[0], depth + 1);
          if (inner) return inner;
        }
        return { t: new Map([[n.key, 1]]), k: 0 };
      }
      const x = v.args[0] && lin(s, v.args[0], depth + 1),
        y = v.args[1] && lin(s, v.args[1], depth + 1);
      if (!x || !y) return null;
      const yc = y.t.size === 0 || [...y.t.values()].every(c => c === 0) ? y.k : null;
      const xc = x.t.size === 0 || [...x.t.values()].every(c => c === 0) ? x.k : null;
      switch (v.kind) {
        case 'add':
          return add(x, y);
        case 'sub':
          return add(x, y, -1);
        case 'shl':
          return yc !== null && yc >= 0 && yc < 32 ? scale(x, 2 ** yc | 0) : null;
        case 'mul':
          return yc !== null ? scale(x, yc) : xc !== null ? scale(y, xc) : null;
        default:
          return null;
      }
    };
    const recvKey = (s: TypedValue, v: TypedValue): string | null => (v.kind === 'get' ? (name(s, v.attrs.local)?.key ?? null) : null);
    let open = new Map<string, Site[]>();
    const close = () => {
      const role = (x: Site, target: number) =>
        plan.set(x.v, x.k === target ? { site: x, mode: 'keep' } : { site: x, mode: 'check', check: target });
      for (const sites of open.values()) {
        if (sites.length < 2) continue;
        const ks = sites.map(x => x.k),
          max = Math.max(...ks),
          min = Math.min(...ks);
        const [first, second, ...rest] = sites;
        if (!first.symbolic || min === max) {
          // constant positions ≥ 0, or one position repeated: one check covers the group
          role(first, max);
          for (const x of [second, ...rest]) plan.set(x.v, { site: x, mode: 'unchecked' });
        } else {
          if (sites.length < 3) continue;
          role(first, max);
          role(second, min);
          for (const x of rest) plan.set(x.v, { site: x, mode: 'unchecked' });
        }
      }
      open = new Map();
    };
    // a store keeps every capacity word intact when it writes a buffer's data: a checked caddr at a constant position
    // c ≥ 0 with 2c + offset ≥ 4 (the capacity is the first 4 bytes)
    const safeStore = (s: TypedValue): boolean => {
      const a = s.args[0] as TypedValue;
      if (a.kind !== 'caddr') return false;
      const p = lin(s, a.args[1]);
      return !!p && baseKey(p) === '' && p.k >= 0 && 2 * p.k + (s.attrs.offset ?? 0) >= 4;
    };
    const visit = (s: TypedValue, v: TypedValue): void => {
      for (const a of v.args as TypedValue[]) visit(s, a);
      if (v.kind === 'call') close();
      else if (v.kind === 'caddr') {
        const recv = recvKey(s, v.args[0]),
          p = lin(s, v.args[1]);
        if (recv === null || !p) return;
        const base = baseKey(p);
        if (!base && p.k < 0) return;
        const key = `${recv}|${base}`;
        const sites = open.get(key) ?? [];
        sites.push({ v, s, k: p.k, symbolic: base !== '' });
        open.set(key, sites);
      }
    };
    for (const s of stmts) {
      // the evaluator's order: a store's address, then its value; otherwise the one value or condition
      for (const a of s.args as TypedValue[]) visit(s, a);
      if ((s.kind === 'store' && !safeStore(s)) || s.kind === 'zero') close();
    }
    close();
  }
  if (![...plan.values()].some(p => p.mode !== 'keep')) return false;
  for (const [v, p] of plan) {
    if (p.mode === 'keep') continue;
    const [recv, pos] = v.args as TypedValue[];
    if (p.mode === 'check') {
      const d = (p.check! - p.site.k) | 0;
      v.replaceWith((b: any) => b.add(b.caddr(recv, b.add(pos, b.const({ value: d }))), b.const({ value: Math.imul(-2, d) })));
    } else v.replaceWith((b: any) => b.add(recv, b.shl(pos, b.const({ value: 1 }))));
  }
  sweep(f);
  return true;
}
