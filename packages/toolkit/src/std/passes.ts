// std/passes.ts — passes every IR gets for free from its ops' declarations: fold uses the eval lambdas, dce and sweep
// the effect flags, cse the commutative flags, verifySSA the block structure. Each is an ordinary tk.pass.

import { TkError } from '../diag.ts';
import { ATTR_TYPES } from '../attributes.ts';
import { Pass } from '../pass.ts';
import { dominators } from './graph.ts';
import type { Block } from '../function.ts';
import type { Value } from '../value.ts';

/** evaluate pure ops whose arguments are all constants, with the ops' own eval lambdas */
export const fold: Pass = new Pass('fold')
  .doc({ summary: "evaluate pure ops whose arguments are constants (the IR's const op), with their eval lambdas" })
  .each(v => {
    const c = v.ir.constOp;
    if (!c || v.op === c || !v.pure || !v.spec.eval || !v.args.length || !v.args.every(a => a.op === c)) return;
    const k = c.attrNames[0];
    const r = v.spec.eval(
      v.args.map(a => a.attrs[k]),
      v.attrs,
      {},
      v,
    );
    if (!ATTR_TYPES[c.attrs[k]](r)) return;
    v.replaceWith(b => b[c.name](r));
  });

/** erase pure values and phis that nothing uses, until none is left; an expression graph's root is live */
export const dce: Pass = new Pass('dce').doc({ summary: 'erase pure values and phis that nothing uses' }).run(fn => {
  for (let changed = true; changed; ) {
    changed = false;
    for (const v of fn.values().reverse())
      if (!v.erased && v !== fn.root && (v.pure || v.kind === 'phi') && !v.uses.length) {
        v.erase();
        changed = true;
      }
  }
});

/** a number for every object, so that attributes that are objects compare by identity */
const objects = new WeakMap<object, number>();
let objectCount = 0;
function attrKey(x: unknown): string {
  if (typeof x === 'function' || (typeof x === 'object' && x !== null)) {
    let n = objects.get(x);
    if (n === undefined) objects.set(x, (n = objectCount++));
    return `#${n}`;
  }
  return typeof x === 'number' ? String(Object.is(x, -0) ? '-0' : x) : JSON.stringify(x) + typeof x;
}

/** replace a pure value by an equal one that dominates it: the same op, attributes and arguments (in either order, if the op is commutative) */
export const cse: Pass = new Pass('cse')
  .doc({ summary: 'compute every pure value once: reuse an equal value that dominates it' })
  .run(fn => {
    const ids = new Map<Value<any>, number>();
    const id = (v: Value<any>): number => {
      let n = ids.get(v);
      if (n === undefined) ids.set(v, (n = ids.size));
      return n;
    };
    const seen = new Map<string, Value<any>>();
    let count = 0;
    /** the values of one block; returns the keys it added, which only the blocks below it may use */
    const values = (list: Value<any>[]): string[] => {
      const added: string[] = [];
      for (const v of list) {
        if (!v.pure || !v.hasResult || v === fn.root) continue;
        const args = v.args.map(id);
        if (v.spec.commutative) args.sort((a, b) => a - b);
        const key = `${v.kind}(${args})${v.op.attrNames.map(k => attrKey(v.attrs[k])).join('|')}`;
        const w = seen.get(key);
        if (w) {
          v.replaceWith(w);
          count++;
        } else {
          seen.set(key, v);
          added.push(key);
        }
      }
      return added;
    };
    if (fn.expr) {
      values(fn.values());
      return count;
    }
    const tree = dominators(fn);
    const stack: { block: Block<any> | null; undo: string[] }[] = [{ block: fn.entry, undo: [] }];
    while (stack.length) {
      const { block, undo } = stack.pop()!;
      for (const k of undo) seen.delete(k);
      if (!block) continue;
      stack.push({ block: null, undo: values(block.values()) });
      for (const c of tree.children(block)) stack.push({ block: c, undo: [] });
    }
    return count;
  });

/**
 * erase what no effect and no terminator needs, values that only use each other included. An op with `into: i` writes to
 * the object its argument i names: it is kept only while something that is kept reads that object.
 */
export const sweep: Pass = new Pass('sweep')
  .doc({ summary: 'erase everything that no effect needs, cycles included' })
  .run(fn => {
    const all = fn.values();
    const live = new Set<Value<any>>();
    const work: Value<any>[] = [];
    const into = new Map<Value<any>, Value<any>[]>();
    const mark = (v: Value<any>): void => {
      if (live.has(v)) return;
      live.add(v);
      work.push(v);
    };
    for (const v of all) {
      const at = v.spec.into;
      if (at !== undefined && v.args[at]) into.set(v.args[at], [...(into.get(v.args[at]) ?? []), v]);
      else if (v === fn.root || (!v.pure && v.kind !== 'phi')) mark(v);
    }
    while (work.length) {
      const v = work.pop()!;
      v.args.forEach(mark);
      into.get(v)?.forEach(mark);
    }
    return fn.eraseAll(all.filter(v => !live.has(v)));
  });

/** throw if the function is not well formed SSA: terminators last, phis first and per predecessor, defs dominate uses */
export const verifySSA: Pass = new Pass('verify-ssa')
  .doc({ summary: 'check the block structure and that every definition dominates its uses' })
  .run(fn => {
    if (fn.expr) return;
    const bad: string[] = [];
    const { dominates } = dominators(fn);
    for (const b of fn.blocks) {
      const vs = b.values();
      if (!b.terminator) bad.push(`${b.name} has no terminator`);
      vs.forEach((v, i) => {
        if (v.op.terminator && i !== vs.length - 1) bad.push(`${b.name}: ${v.kind} is not the last value`);
        if (v.kind === 'phi' && vs.slice(0, i).some(x => x.kind !== 'phi')) bad.push(`${b.name}: phi ${v.ref} after a non-phi`);
        for (const a of v.args) if (!a.uses.includes(v)) bad.push(`${v.ref} uses ${a.ref}, whose use list does not know it`);
        if (v.kind === 'phi') {
          const preds = b.preds;
          const inc: Block<any>[] = v.incomingBlocks!;
          if (inc.length !== preds.length || !preds.every(p => inc.includes(p)))
            bad.push(
              `phi ${v.ref} in ${b.name} has inputs from [${inc.map(x => x.name)}], the block's predecessors are [${preds.map(x => x.name)}]`,
            );
          v.args.forEach((a: any, k: number) => {
            if (a.kind !== 'param' && !dominates(a.block!, inc[k]))
              bad.push(`phi ${v.ref}: ${a.ref} does not dominate the end of ${inc[k].name}`);
          });
        } else
          for (const a of v.args) {
            if (a.erased) bad.push(`${v.ref} uses the erased ${a.ref}`);
            else if (a.kind !== 'param' && (a.block === b ? vs.indexOf(a) > i : !dominates(a.block!, b)))
              bad.push(`${v.ref} (${v.kind}) in ${b.name} uses ${a.ref}, which does not dominate it`);
          }
      });
    }
    if (bad.length)
      throw new TkError(`verify-ssa: ${fn.name}: ${bad.length} problem${bad.length > 1 ? 's' : ''}\n  ${bad.join('\n  ')}`);
  });
