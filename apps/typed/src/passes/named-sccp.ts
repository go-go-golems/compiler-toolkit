// named-sccp.ts — sparse conditional constant propagation (Wegman and Zadeck) over the single-assignment view
// (analyses.ts `ssa`): one lattice value per SSA name and one flag per control-flow edge, propagated together, so a
// branch on a constant makes the other edge dead, which can make a phi constant, which can decide another branch.
//
// The lattice is the flat one: `undefined` (no value seen yet: W-Z's ⊤), a constant, `VARIES` (W-Z's ⊥). A parameter
// varies, a local's initial value is 0, an operator is evaluated by its op's eval lambda when its operands are
// constants (`FOLDS`: eqz, the i32 operators, the f32 operators `fold` evaluates); an operator that would trap there
// (a division by zero) varies, as does any load, call, checked address or call leaf.
//
// The pass then replaces every `get` in an executable block whose name is a constant by that constant (an `fconst`
// for an f32 local). Folding the conditions that became constant and removing dead arms is left to fold and cfg.
// Port of the workbench's src/typed/sccp.ts (which solves the same equations with its stdlib's `solveFor`; here a
// chaotic iteration over the executable blocks in reverse postorder until nothing changes).

import { metaOf, stmtsOf, sweep, treeOf, typeClass, type TypedBlock, type TypedFn, type TypedValue } from '../ir.ts';
import { ssa as ssaAnalysis, type SsaView } from './analyses.ts';
import { evalOp, FOLDS } from './named-util.ts';

export const VARIES = 'varies' as const;
export type Lat = undefined | number | typeof VARIES;

export interface SccpResult {
  /** SSA name -> lattice value (absent: never seen to execute) */
  values: Map<string, Lat>;
  blocks: Set<TypedBlock>;
  /** executable edges, as from -> targets (null: the virtual entry) */
  edges: Map<TypedBlock | null, Set<TypedBlock>>;
  rounds: number;
}

const meet = (a: Lat, b: Lat): Lat => (a === undefined ? b : b === undefined ? a : a === b ? a : VARIES);

/** the SCCP fixpoint of one function, on its SSA view */
export function sccpOf(f: TypedFn, view: SsaView): SccpResult {
  const values = new Map<string, Lat>();
  const blocks = new Set<TypedBlock>([f.entry as TypedBlock]);
  const edges = new Map<TypedBlock | null, Set<TypedBlock>>([[null, new Set([f.entry as TypedBlock])]]);
  for (const [n, d] of view.names)
    if (d.kind === 'param') values.set(n, VARIES);
    else if (d.kind === 'init') values.set(n, 0);
  const evalTree = (v: TypedValue): Lat => {
    if (v.kind === 'const') return v.attrs.value | 0;
    if (v.kind === 'fconst') return v.attrs.bits | 0;
    if (v.kind === 'get') {
      const n = view.uses.get(v);
      return n === undefined ? undefined : values.get(n);
    }
    if (!FOLDS.has(v.kind)) return VARIES;
    const xs = v.args.map((a: TypedValue) => evalTree(a));
    if (xs.some((x: Lat) => x === VARIES)) return VARIES;
    if (xs.some((x: Lat) => x === undefined)) return undefined;
    const r = evalOp(v.kind, xs as number[]);
    return r === null ? VARIES : r;
  };
  const executable = (from: TypedBlock | null, to: TypedBlock) => edges.get(from)?.has(to) ?? false;
  // reverse postorder: a block's forward predecessors before it
  const order: TypedBlock[] = [];
  {
    const seen = new Set<TypedBlock>();
    const visit = (b: TypedBlock) => {
      seen.add(b);
      for (const s of b.succs as TypedBlock[]) if (!seen.has(s)) visit(s);
      order.push(b);
    };
    visit(f.entry as TypedBlock);
    order.reverse();
  }
  let rounds = 0;
  for (let changed = true; changed; ) {
    changed = false;
    rounds++;
    const set = (n: string, x: Lat) => {
      if (x === undefined) return;
      const old = values.get(n);
      const nu = meet(old, x);
      if (nu !== old) {
        values.set(n, nu);
        changed = true;
      }
    };
    const mark = (from: TypedBlock, to: TypedBlock) => {
      let s = edges.get(from);
      if (!s) edges.set(from, (s = new Set()));
      if (!s.has(to)) {
        s.add(to);
        changed = true;
      }
      if (!blocks.has(to)) {
        blocks.add(to);
        changed = true;
      }
    };
    for (const b of order) {
      if (!blocks.has(b)) continue;
      for (const p of view.phis.get(b) ?? [])
        for (const [pred, arg] of p.args) if (executable(pred, b)) set(p.name, values.get(arg));
      for (const s of stmtsOf(b)) {
        if (s.kind === 'set') {
          const n = view.defs.get(s);
          if (n !== undefined) set(n, evalTree(s.args[0]));
        } else if (s.kind === 'jump') mark(b, s.targets![0]);
        else if (s.kind === 'br') {
          const c = evalTree(s.args[0]);
          if (c === VARIES) {
            mark(b, s.targets![0]);
            mark(b, s.targets![1]);
          } else if (c !== undefined) mark(b, s.targets![c ? 0 : 1]);
        }
      }
    }
  }
  return { values, blocks, edges, rounds };
}

/** sccp on one function: whether it replaced a read */
export function sccpFn(f: TypedFn): boolean {
  if (!(f.meta.locals ?? []).length) return false;
  const view = f.get(ssaAnalysis);
  const res = sccpOf(f, view);
  const locals = metaOf(f).locals;
  const todo: [TypedValue, number][] = [];
  for (const b of f.blocks as TypedBlock[]) {
    if (!res.blocks.has(b)) continue;
    for (const s of stmtsOf(b))
      for (const t of s.args as TypedValue[])
        for (const v of treeOf(t)) {
          if (v.kind !== 'get') continue;
          const n = view.uses.get(v);
          const c = n === undefined ? undefined : res.values.get(n);
          if (typeof c === 'number') todo.push([v, c]);
        }
  }
  for (const [v, c] of todo)
    v.replaceWith((b: any) =>
      typeClass(locals[v.attrs.local].type) === 'f32' ? b.fconst({ bits: c }) : b.const({ value: c }),
    );
  if (todo.length) sweep(f);
  return todo.length > 0;
}
