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
    if (!c || v.op === c || v.regions || !v.pure || v.spec.ambient || !v.spec.eval || !v.args.length || !v.args.every(a => a.op === c)) return;
    const [k, type] = c.attrNames;
    if (type && !ATTR_TYPES[c.attrs[type]](v.type)) return;
    const r = v.spec.eval(
      v.args.map(a => a.attrs[k]),
      v.attrs,
      {},
      v,
      [],
    );
    if (!ATTR_TYPES[c.attrs[k]](r)) return;
    // a constant of a typed IR also says its type, in its second attribute
    v.replaceWith(b => (type ? b[c.name]({ [k]: r, [type]: v.type }) : b[c.name](r)));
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

/** replace a pure value by an equal one that dominates it: the same op, attributes and arguments (in either order, if the op is commutative) */
export const cse: Pass = new Pass('cse')
  .doc({ summary: 'compute every pure value once: reuse an equal value that dominates it' })
  .run(fn => {
    // values, and attributes that are objects, functions or symbols, compare by identity: a number for each
    const ids = new Map<unknown, number>();
    const id = (x: unknown): number => {
      let n = ids.get(x);
      if (n === undefined) ids.set(x, (n = ids.size));
      return n;
    };
    const attr = (x: unknown): string => {
      if (typeof x === 'string') return JSON.stringify(x);
      if (typeof x === 'bigint') return `${x}n`;
      if ((typeof x === 'object' && x !== null) || typeof x === 'function' || typeof x === 'symbol') return `#${id(x)}`;
      return Object.is(x, -0) ? '-0' : String(x);
    };
    const seen = new Map<string, Value<any>>();
    let count = 0;
    /** the values of one block; returns the keys it added, which only the blocks below it may use */
    const values = (list: Value<any>[]): string[] => {
      const added: string[] = [];
      for (const v of list) {
        // A body's captures see the preceding definitions, never the owner or a sibling's locals.
        if (v.regions) {
          for (const r of v.regions) for (const key of values(r.values())) seen.delete(key);
          continue;
        }
        if (!v.pure || !v.hasResult || v === fn.root) continue;
        const args = v.args.map(id);
        if (v.spec.commutative) args.sort((a, b) => a - b);
        const key = `${v.kind}(${args})${v.op.attrNames.map(k => attr(v.attrs[k])).join('|')}`;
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
    if (fn.root) mark(fn.root);
    for (const v of all) {
      const at = v.spec.into;
      if (at !== undefined && v.args[at]) into.set(v.args[at], [...(into.get(v.args[at]) ?? []), v]);
      // Only an observable operation keeps its enclosing bodies. Parameters and yields
      // belong to the live owner, not the other way around.
      else if (v.spec.effect || (v.op.terminator && !v.block?.owner) || (v.kind === 'arg' && !v.block?.owner)) mark(v);
    }
    while (work.length) {
      const v = work.pop()!;
      if (v.block?.owner) mark(v.block.owner);
      for (const r of v.regions ?? []) {
        r.params.forEach(mark);
        if (r.terminator) mark(r.terminator);
      }
      v.args.forEach(mark);
      into.get(v)?.forEach(mark);
    }
    return fn.eraseAll(all.filter(v => !live.has(v)));
  });

/** the values that `v` needs from outside of itself: its arguments, and what its regions use */
function needs(v: Value<any>): Value<any>[] {
  if (!v.regions) return v.args;
  const inside = new Set<unknown>(v.regions.flatMap(r => r.deep()));
  return [...v.args, ...[...inside].flatMap(x => (x as Value<any>).args).filter(a => !inside.has(a))];
}

/**
 * pure values move out of the regions whose parameters and values they do not need, as far as possible. They are then
 * computed once, even if the region never runs. An op with `speculate: false`, or one with such an op in its regions, leaves
 * a region only if its owner says that the region runs (`runs`).
 */
export const hoist: Pass = new Pass('hoist')
  .doc({ summary: 'move pure values out of the regions they do not depend on' })
  .run(fn => {
    const walk = (b: Block<any>): void => {
      for (const v of b.values()) {
        if (v.regions) for (const r of v.regions) walk(r);
        if (!v.pure) continue;
        const careful = [v, ...(v.regions ?? []).flatMap(r => r.deep())].some(x => x.spec.speculate === false);
        const from = needs(v);
        let at = v.block!;
        let owner: Value<any> | null = null;
        while (at.owner && !from.some(a => a.block === at) && (!careful || at.owner.spec.runs?.(at.owner as any))) {
          owner = at.owner;
          at = owner.block!;
        }
        if (owner) v.moveTo(at, { before: owner });
      }
    };
    for (const b of fn.blocks) walk(b);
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
    // regions: a value may be used later in its block, and in the regions of what follows it there
    const place = new Map<Value<any>, number>();
    for (const b of fn.blocks) b.values().forEach((v, i) => place.set(v, i));
    const visible = (a: Value<any>, user: Value<any>): boolean => {
      if (a.kind === 'param') return true;
      let u = user;
      while (u.block !== a.block) {
        const owner = u.block!.owner;
        if (!owner) return !a.block!.owner && dominates(a.block!, u.block!);
        u = owner;
      }
      return place.get(a)! < place.get(u)!;
    };
    const region = (r: Block<any>, owner: Value<any>): void => {
      const vs = r.values();
      const where = `a region of ${owner.ref} (${owner.kind})`;
      vs.forEach((v, i) => place.set(v, i));
      if (r.owner !== owner) bad.push(`${where} belongs to another value`);
      if (r.terminator?.kind !== 'yield') bad.push(`${where} does not end with yield`);
      vs.forEach((v, i) => {
        if (v.op.terminator && i !== vs.length - 1) bad.push(`${where}: ${v.kind} is not the last value`);
        for (const a of v.args)
          if (a.erased) bad.push(`${v.ref} uses the erased ${a.ref}`);
          else if (!visible(a, v)) bad.push(`${v.ref} (${v.kind}) in ${where} uses ${a.ref}, which is not visible there`);
        for (const x of v.regions ?? []) region(x, v);
      });
    };
    for (const b of fn.blocks) for (const v of b.values()) for (const r of v.regions ?? []) region(r, v);
    // types: what an op says about its arguments must still hold
    for (const v of fn.values())
      if (typeof v.spec.type === 'function' && !Object.prototype.hasOwnProperty.call(fn.ir.valueProto, 'type')) {
        let now: unknown;
        try {
          now = v.spec.type(v);
        } catch (e) {
          bad.push(`${v.ref} (${v.kind}): ${(e as Error).message}`);
          continue;
        }
        if (now !== v.type) bad.push(`${v.ref} (${v.kind}) has the type ${v.type}, its arguments say ${now}`);
      }
    if (bad.length)
      throw new TkError(`verify-ssa: ${fn.name}: ${bad.length} problem${bad.length > 1 ? 's' : ''}\n  ${bad.join('\n  ')}`);
  });
