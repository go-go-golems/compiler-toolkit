import { isPure, isStmt, metaOf, stmtsOf, treeOf, type TypedBlock, type TypedFn, type TypedValue } from '../ir.ts';
import { readsOf, stmtTrees, type LiveView } from './analyses.ts';

const NOT_MOVABLE = new Set(['call', 'result', 'div', 'rem', 'divu', 'remu', 'caddr']);
const readsMemoryOnly = (v: TypedValue): boolean => !NOT_MOVABLE.has(v.kind) && v.args.every(a => readsMemoryOnly(a as TypedValue));
const treesOf = (s: TypedValue): TypedValue[] => stmtTrees(s).flatMap(t => (isStmt(t) ? [] : treeOf(t)));
const callsIn = (s: TypedValue) => treesOf(s).some(v => v.kind === 'call');
const readsIn = (s: TypedValue, l: number) => treesOf(s).filter(v => v.kind === 'get' && v.attrs.local === l).length;

/**
 * Forward substitution: a temporary (a local set once, not a parameter) assigned a pure value and read once, by a
 * later statement of the same block after which it is dead, is replaced by the value; with `loads`, also a value that
 * reads memory (no call, leaf or trapping operator) when no store, zero or call lies between and the reader calls
 * nothing. One substitution per block per run (liveness changes); the pipeline repeats the pass.
 */
export function substitute(f: TypedFn, loads: boolean, live: LiveView): boolean {
  const locals = metaOf(f).locals;
  const defCount = new Map<number, number>();
  for (const b of f.blocks as TypedBlock[])
    for (const s of stmtsOf(b)) if (s.kind === 'set') defCount.set(s.attrs.local, (defCount.get(s.attrs.local) ?? 0) + 1);
  // plans first (liveness is of the function as it is), then the rewrites
  const plans: [TypedValue, TypedValue][] = [];
  for (const b of f.blocks as TypedBlock[]) {
    const ss = stmtsOf(b);
    for (let i = 0; i < ss.length; i++) {
      const d = ss[i];
      if (d.kind !== 'set') continue;
      const l = d.attrs.local as number;
      if (defCount.get(l) !== 1 || locals[l].param) continue;
      const value = d.args[0] as TypedValue;
      const pure = isPure(value);
      if (!pure && !(loads && readsMemoryOnly(value))) continue;
      const operands = readsOf(value);
      let users = 0,
        user: TypedValue | null = null,
        blocked = false,
        written = false;
      for (let j = i + 1; j < ss.length; j++) {
        const s = ss[j];
        const n = readsIn(s, l);
        if (n) {
          users += n;
          if (!user) user = s;
          else break;
        } else if (!user && (s.kind === 'store' || s.kind === 'zero' || callsIn(s))) written = true;
        if (s.kind === 'set' && (operands.has(s.attrs.local) || s.attrs.local === l)) {
          if (!user) blocked = true;
          break;
        }
      }
      if (blocked || users !== 1 || !user || live.after(user).has(l)) continue;
      if (!pure && (written || callsIn(user))) continue;
      plans.push([d, user]);
      break; // one per block per run
    }
  }
  for (const [d, user] of plans) {
    const l = d.attrs.local as number;
    const get = treesOf(user).find(v => v.kind === 'get' && v.attrs.local === l)!;
    const value = d.args[0] as TypedValue;
    for (const v of treeOf(value)) v.moveTo(user.block as any, { before: get as any });
    get.replaceWith(value as any);
    d.erase();
  }
  return plans.length > 0;
}
