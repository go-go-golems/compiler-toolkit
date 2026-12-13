// opt/gvn.ts — common subexpressions on mid: value numbering scoped by the dominator tree (as LLVM's EarlyCSE), which
// replaces ctk-c's cse.ts (design §7.1: on SSA, a hash of value numbers).
//
// The function's dominator tree is walked from the entry; a table maps each value's key (its op, its operands, its
// attributes but not its facts) to the first value with that key on the path from the entry, and a value whose key is
// there is replaced by it. Keys:
//
//   - pure values, and the numeric ops that may trap (a division that did not trap the first time computes the same
//     the second time, without trapping); commutative ops with their operands in a fixed order;
//   - loads that are not volatile, by address: a load is replaced by an earlier load or store of the same address
//     when no write between may touch its bytes (alias.ts: other objects, slots whose address does not escape, which
//     calls cannot reach); the walk keeps the writes on the path from the entry, and a block entered from more than
//     its dominator starts with an unknown write (anything may have been written on the other paths). A plain store makes its
//     value available to a load of the same address and width in its generation (store-to-load forwarding), a narrow
//     one its value masked or sign-extended as the load would (statemate's flags: a byte stored, then tested), and a
//     word store its bytes, halves or words to the narrower loads of a part of it (shifted, then masked or extended);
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
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { LOADS } from '../opcodes.ts';
import { FACT_ATTRS } from '../facts.ts';
import { accessOf, escapingSlots, mayAlias } from './alias.ts';
import type { Access } from './alias.ts';
import type { AnyBlock, AnyFn, OptOptions, V } from './util.ts';

const LOAD_KINDS: ReadonlySet<string> = new Set([...LOADS, 'v128.load', 'v128.load_extend', 'v128.load_splat', 'v128.load_zero']);
type Conv = (b: AnyBuilder, x: V) => V;
const mask = (w: 'i32' | 'i64', bits: number): Conv => (b, x) => b[`${w}.and`](x, w === 'i32' ? b['i32.const']((2 ** bits - 1) | 0) : b['i64.const']((1n << BigInt(bits)) - 1n));
const ext = (op: string): Conv => (b, x) => b[op](x);
/** a store's kind, and the loads of the same width that read back what it wrote: as it is, or extended from its bits */
const FORWARD: Record<string, Record<string, Conv | null>> = {
  'i32.store': { 'i32.load': null },
  'i64.store': { 'i64.load': null },
  'f32.store': { 'f32.load': null },
  'f64.store': { 'f64.load': null },
  'i32.store8': { 'i32.load8_u': mask('i32', 8), 'i32.load8_s': ext('i32.extend8_s') },
  'i32.store16': { 'i32.load16_u': mask('i32', 16), 'i32.load16_s': ext('i32.extend16_s') },
  'i64.store8': { 'i64.load8_u': mask('i64', 8), 'i64.load8_s': ext('i64.extend8_s') },
  'i64.store16': { 'i64.load16_u': mask('i64', 16), 'i64.load16_s': ext('i64.extend16_s') },
  'i64.store32': { 'i64.load32_u': mask('i64', 32), 'i64.load32_s': ext('i64.extend32_s') },
};
/**
 * The narrower loads of a part of what a word store wrote (little-endian), as conversions of the stored value: a byte
 * or half of an i32, a word of an i64, at its byte offset within the store (a struct copied as one word, then read field
 * by field: doomgeneric's `struct color c = colors[i]`, then c.r, c.g, c.b).
 */
const shifted = (w: 'i32' | 'i64', bytes: number, then: (b: AnyBuilder, x: V) => V): Conv => (b, x) =>
  then(b, bytes ? b[`${w}.shr_u`](x, w === 'i32' ? b['i32.const'](8 * bytes) : b['i64.const'](BigInt(8 * bytes))) : x);
const PARTS: Record<string, [load: string, at: number, conv: Conv][]> = {
  'i32.store': [
    ...[0, 1, 2, 3].flatMap(k => [
      ['i32.load8_u', k, shifted('i32', k, (b, x) => b['i32.and'](x, b['i32.const'](0xff)))],
      ['i32.load8_s', k, shifted('i32', k, (b, x) => b['i32.extend8_s'](x))],
    ] as [string, number, Conv][]),
    ...[0, 2].flatMap(k => [
      ['i32.load16_u', k, shifted('i32', k, (b, x) => b['i32.and'](x, b['i32.const'](0xffff)))],
      ['i32.load16_s', k, shifted('i32', k, (b, x) => b['i32.extend16_s'](x))],
    ] as [string, number, Conv][]),
  ],
  'i64.store': [0, 4].map(k => ['i32.load', k, shifted('i64', k, (b, x) => b['i32.wrap_i64'](x))] as [string, number, Conv]),
};
/** what a load is replaced by: a value, or the value a narrow store wrote (its operand when the load comes) converted */
interface Fwd {
  store: V;
  conv: Conv;
}
const COMMUTATIVE = /^(i32|i64)\.(add|mul|and|or|xor|eq|ne)$|^(f32|f64)\.(eq|ne)$/;

const attrKey = (v: V, skip?: string): string => {
  let s = '';
  for (const n of v.op.attrNames as string[]) {
    if (FACT_ATTRS.has(n) || n === 'align' || n === 'hint' || n === skip) continue;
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

/** at most this many writes are looked at between a load and an earlier access to its address */
const MAX_WRITES = 256;

/** a load's or store's value at an address, with the write log's length when it was taken */
interface MemEntry {
  value: V | Fwd;
  at: number;
  acc: Access;
}

/** common subexpressions of one function; the number of values replaced */
export function gvnFunction(fn: AnyFn, opts: OptOptions = {}): number {
  const dom = tk.std.dominators(fn);
  const preds = new Map<AnyBlock, number>();
  for (const b of fn.blocks as AnyBlock[]) for (const s of (b.succs as AnyBlock[])) preds.set(s, (preds.get(s) ?? 0) + 1);
  const escaping = escapingSlots(fn);
  const globals = opts.globals?.escaping(fn);
  const table = new Map<string, V>();
  const mem = new Map<string, MemEntry>();
  // the writes on the path from the entry: what each wrote (alias.ts), or null where anything may have been written
  const log: (Access | null)[] = [];
  let ggen = 0,
    replaced = 0;
  const valid = (e: MemEntry, acc: Access): boolean => {
    if (log.length - e.at > MAX_WRITES) return false;
    for (let i = e.at; i < log.length; i++) {
      const w = log[i];
      if (w === null || mayAlias(acc, w, fn, escaping, globals)) return false;
    }
    return true;
  };
  // iterative preorder walk; each frame undoes its table entries on exit
  interface Frame {
    b: AnyBlock;
    undo: (() => void)[];
    logEnd: number;
    ggen: number;
    kids: AnyBlock[] | null;
    i: number;
  }
  const enter = (b: AnyBlock, parent: Frame | null): Frame => {
    // the path from the entry: the dominator's log; a block entered from elsewhere too may be reached past any write
    log.length = parent ? parent.logEnd : 0;
    const single = parent !== null && preds.get(b) === 1 && (b.preds as AnyBlock[])[0] === parent.b;
    if (!single) (log.push(null), (ggen += 1));
    const f: Frame = { b, undo: [], logEnd: 0, ggen, kids: null, i: 0 };
    const put = <T>(m: Map<string, T>, k: string, v: T) => {
      const old = m.get(k);
      m.set(k, v);
      f.undo.push(() => (old === undefined ? m.delete(k) : m.set(k, old)));
    };
    const wrote = (v: V) => {
      if (writesMemory(v)) log.push(opts.globals ? opts.globals.access(v) : accessOf(v));
      if (writesGlobal(v)) ggen++;
    };
    for (const v of [...(b.values() as V[])]) {
      if (v.erased || !v.hasResult || v.kind === 'arg' || v.kind === 'param') {
        wrote(v);
        if (FORWARD[v.kind] && !v.attrs.volatile) {
          const acc = accessOf(v);
          for (const [load, conv] of Object.entries(FORWARD[v.kind]!))
            put(mem, `${load}|${(v.args[0] as V).id}|offset=${v.attrs.offset}`, { value: conv ? { store: v, conv } : (v.args[1] as V), at: log.length, acc });
          for (const [load, at, conv] of PARTS[v.kind] ?? [])
            put(mem, `${load}|${(v.args[0] as V).id}|offset=${(v.attrs.offset as number) + at}`, { value: { store: v, conv }, at: log.length, acc });
        }
        continue;
      }
      let e: V | undefined;
      if (v.pure || (v.spec.effect === 'trap' && v.args.length) || v.kind === 'global.get') {
        let key = v.kind === 'global.get' ? `${v.kind}(${v.attrs.global})#g${ggen}` : `${v.kind}(${argKey(v)})${attrKey(v)}`;
        if (!v.args.length && v.kind !== 'global.get') key += `@${b.name}`;
        e = table.get(key);
        if (!e || e.erased) put(table, key, v);
      } else if (LOAD_KINDS.has(v.kind) && !v.attrs.volatile) {
        // the attributes that change what a load reads are part of its key: a SIMD load's shape and signedness (PR #16
        // review: an unsigned load_extend took a signed one's value). A scalar load has none, so a store's forwarding
        // entry, keyed by kind, address and offset alone, still finds it.
        const key = `${v.kind}|${(v.args[0] as V).id}|offset=${v.attrs.offset}${attrKey(v, 'offset')}`;
        const acc = accessOf(v);
        const found = mem.get(key);
        if (found && valid(found, acc)) {
          const x = found.value;
          // a narrow store's value, extended as the load would
          e = (x as V).op ? (x as V) : (x as Fwd).store.erased ? undefined : (x as Fwd).conv(fn.builder(v) as unknown as AnyBuilder, (x as Fwd).store.args[1] as V);
        }
        if (!e || e.erased) put(mem, key, { value: v, at: log.length, acc });
      }
      if (e && !e.erased && e !== v && e.type === v.type) {
        if (e.kind === v.kind) intersectFacts(e, v);
        v.replaceWith(e);
        replaced++;
        continue;
      }
      wrote(v);
    }
    f.logEnd = log.length;
    return f;
  };
  const stack: Frame[] = [enter(fn.entry as AnyBlock, null)];
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    if (!top.kids) top.kids = dom.children(top.b) as AnyBlock[];
    if (top.i < top.kids.length) {
      const k = top.kids[top.i++]!;
      stack.push(enter(k, top));
      continue;
    }
    for (let i = top.undo.length - 1; i >= 0; i--) top.undo[i]!();
    stack.pop();
    // the global reads of a block after a sibling's subtree start again (its global.set and calls are not undone)
    ggen += 1;
  }
  return replaced;
}

export const gvn = tk
  .pass('gvn')
  .doc({ summary: 'common subexpressions by dominator-scoped value numbering, loads by address and alias, global reads by generation' })
  .run(fn => void gvnFunction(fn as AnyFn));
