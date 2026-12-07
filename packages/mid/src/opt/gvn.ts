// opt/gvn.ts — common subexpressions on mid: value numbering scoped by the dominator tree (as LLVM's EarlyCSE), which
// replaces ctk-c's cse.ts (design §7.1: on SSA, a hash of value numbers).
//
// The function's dominator tree is walked from the entry; a table maps each value's key (its op, its operands, its
// attributes but not its facts) to the first value with that key on the path from the entry, and a value whose key is
// there is replaced by it. Keys:
//
//   - pure values, and the numeric ops that may trap (a division that did not trap the first time computes the same
//     the second time, without trapping); commutative ops with their operands in a fixed order;
//   - loads that are not volatile, with a memory generation: every value that may write memory (a store, a bulk
//     memory op, a call) starts a new generation, and so does a block entered from more than its dominator, so a
//     load is replaced only by one of the same address with nothing that may write between. A plain store makes its
//     value available to a load of the same address and width in its generation (store-to-load forwarding);
//   - `global.get`, with a generation that `global.set`, calls and the frame's ops start: `stack.slot` takes its bytes
//     below the stack pointer and `frame.leave` restores it (mid's semantics, and what legalizeMid makes of them), so
//     the stack pointer read at a function's entry and again after its slots differ (QuickJS's js_call_c_function: its
//     alloca's block, put below the entry's stack pointer, overlapped the frame's slots).
//
// Constants and the other values without operands (`global.addr`, `func.addr`) are merged only within a block: one
// in the entry block standing for copies in every loop would live through the whole function, and the backends do
// not rematerialize.
//
// Facts. The value that stays may carry a fact the replaced one did not (an `nsw` add standing for a plain one): the
// fact would then hold for the replaced value's uses only if it held for the first value, so the surviving value
// keeps only the facts both had (LLVM's `andIRFlags`).

import { tk } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES } from '../opcodes.ts';
import { FACT_ATTRS } from '../facts.ts';
import type { AnyBlock, AnyFn, V } from './util.ts';

const LOAD_KINDS: ReadonlySet<string> = new Set([...LOADS, 'v128.load', 'v128.load_extend', 'v128.load_splat', 'v128.load_zero']);
const STORE_KINDS: ReadonlySet<string> = new Set(STORES);
/** a store's kind, and the load that reads back what it wrote */
const FORWARD: Record<string, string> = {
  'i32.store': 'i32.load',
  'i64.store': 'i64.load',
  'f32.store': 'f32.load',
  'f64.store': 'f64.load',
};
const COMMUTATIVE = /^(i32|i64)\.(add|mul|and|or|xor|eq|ne)$|^(f32|f64)\.(eq|ne)$/;

const attrKey = (v: V): string => {
  let s = '';
  for (const n of v.op.attrNames as string[]) {
    if (FACT_ATTRS.has(n) || n === 'align' || n === 'hint') continue;
    const a = (v.attrs as Record<string, unknown>)[n];
    if (a === undefined) continue;
    s += `|${n}=${typeof a === 'bigint' ? `${a}n` : typeof a === 'object' ? JSON.stringify(a) : String(a)}`;
  }
  return s;
};
const argKey = (v: V): string => {
  const ids = (v.args as V[]).map(a => a.id as number);
  if (ids.length === 2 && COMMUTATIVE.test(v.kind) && ids[0]! > ids[1]!) ids.reverse();
  return ids.join(',');
};

/** the replaced value's facts are dropped from the one that stays */
function intersectFacts(keep: V, gone: V): void {
  for (const n of keep.op.attrNames as string[])
    if (FACT_ATTRS.has(n) && n !== 'volatile' && (keep.attrs as Record<string, unknown>)[n] && !(gone.attrs as Record<string, unknown>)[n]) keep.setAttr(n, undefined);
}

/** whether v may write a global (and so starts a new generation of global reads): the frame's ops move the stack pointer */
const writesGlobal = (v: V): boolean =>
  v.kind === 'global.set' || v.spec.effect === 'call' || v.kind === 'stack.slot' || v.kind === 'frame.enter' || v.kind === 'frame.leave';

/** whether v may write memory (and so starts a new memory generation) */
const writesMemory = (v: V): boolean => {
  const e = v.spec.effect;
  if (e === 'call') return true;
  if (e !== 'write') return false;
  // a slot or a frame takes stack space; it writes nothing a load reads
  return v.kind !== 'stack.slot' && v.kind !== 'frame.enter' && v.kind !== 'global.set';
};

/** common subexpressions of one function; the number of values replaced */
export function gvnFunction(fn: AnyFn): number {
  const dom = tk.std.dominators(fn);
  const preds = new Map<AnyBlock, number>();
  for (const b of fn.blocks as AnyBlock[]) for (const s of (b.succs as AnyBlock[])) preds.set(s, (preds.get(s) ?? 0) + 1);
  const table = new Map<string, V>();
  let gen = 0,
    ggen = 0,
    replaced = 0;
  // iterative preorder walk; each frame undoes its table entries and restores the generations on exit
  interface Frame {
    b: AnyBlock;
    added: string[];
    gen: number;
    ggen: number;
    kids: AnyBlock[] | null;
    i: number;
  }
  const enter = (b: AnyBlock, parent: AnyBlock | null): Frame => {
    // a block entered only from its dominator keeps its generations; any other may be reached past a write
    const single = parent !== null && preds.get(b) === 1 && (b.preds as AnyBlock[])[0] === parent;
    if (!single) ((gen += 1), (ggen += 1));
    const f: Frame = { b, added: [], gen, ggen, kids: null, i: 0 };
    const put = (k: string, v: V) => {
      table.set(k, v);
      f.added.push(k);
    };
    for (const v of [...(b.values() as V[])]) {
      if (v.erased || !v.hasResult || v.kind === 'arg' || v.kind === 'param') {
        if (writesMemory(v)) gen++;
        if (writesGlobal(v)) ggen++;
        if (FORWARD[v.kind] && !v.attrs.volatile) put(`${FORWARD[v.kind]}|${(v.args[0] as V).id}|offset=${v.attrs.offset}#${gen}`, v.args[1] as V);
        continue;
      }
      let key: string | null = null;
      if (v.pure || (v.spec.effect === 'trap' && v.args.length)) {
        key = `${v.kind}(${argKey(v)})${attrKey(v)}`;
        if (!v.args.length) key += `@${b.name}`;
      } else if (LOAD_KINDS.has(v.kind) && !v.attrs.volatile) key = `${v.kind}|${(v.args[0] as V).id}|offset=${v.attrs.offset}#${gen}`;
      else if (v.kind === 'global.get') key = `${v.kind}(${v.attrs.global})#g${ggen}`;
      if (key !== null) {
        const e = table.get(key);
        if (e && !e.erased && e !== v) {
          if (e.type === v.type) {
            if (e.kind === v.kind) intersectFacts(e, v);
            v.replaceWith(e);
            replaced++;
            continue;
          }
        } else put(key, v);
      }
      if (writesMemory(v)) gen++;
      if (writesGlobal(v)) ggen++;
    }
    return f;
  };
  const stack: Frame[] = [enter(fn.entry as AnyBlock, null)];
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    if (!top.kids) top.kids = dom.children(top.b) as AnyBlock[];
    if (top.i < top.kids.length) {
      const k = top.kids[top.i++]!;
      // the child starts from the generations at the end of its dominator
      stack.push(enter(k, top.b));
      continue;
    }
    for (const k of top.added) table.delete(k);
    stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) ((gen = Math.max(gen, top.gen) + 1), (ggen = Math.max(ggen, top.ggen) + 1));
  }
  return replaced;
}

export const gvn = tk
  .pass('gvn')
  .about('common subexpressions by dominator-scoped value numbering, loads and global reads by generation')
  .run(fn => void gvnFunction(fn as AnyFn));
