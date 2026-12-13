import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { fieldOffset, runtimeClass } from '../rtq/classes.ts';
import { tagged } from '../rtq/gc.ts';
import { STATE } from '../image.ts';
import type { Rt } from '../rtq/lib.ts';

// context.ts — inline caches in compiled code (CTK-JS-007 design-doc/01 §5): the mid sequences of the tjs ops named_load,
// named_store, global_load, keyed_load and keyed_store. Each compares the receiver's map with its site's entries in the
// program's feedback vector (an image FixedArray, four words per entry: runtime/ics.rtq) and, on a hit, loads or stores
// without a call; a miss calls the runtime's miss handler (cold), which does the generic access and fills an entry.
// Keyed accesses keep no entries: their fast path is an in-bounds element of fast elements, tested inline.
//
// The collector: every value here is used at once (a map, a handler, an address derived from a receiver); none lives
// across the miss handler's call, which is the only call, except in lowerConstruct, which marks its two (`tagged`). Stores into heap objects take the write barrier (gc.ts).

export type V = AnyValue;
export type B = Record<string, (...a: unknown[]) => V>;

/** the handler's bits (runtime/ics.rtq) */
export const H = { properties: 1, holder: 2, constant: 4, transition: 8, receiverIsHolder: 16, double: 32 } as const;

export interface IcContext {
  /** the feedback vector's tagged pointer, and the runtime state's (whose slot STATE.protoEpoch is the epoch) */
  vector: number;
  state: number;
  /** the global object's tagged pointer */
  global: number;
  /** a built-in's JSFunction (an image object) by its builtin's name (src/builtins.ts), or 0: the callee compares of
   * charCodeAt and the known built-ins (known.ts) */
  functionOf: (builtin: string) => number;
  /** the `{}` map (an image object: it never moves): four in-object slots, prototype Object.prototype */
  emptyObjectMap: number;
  /** the program's map cells (CTK-JS-018 §3.3; runtime/ics.rtq): an image FixedArray, or 0 when it has none */
  cells: number;
}

export const objects = () => fieldOffset('FixedArray', 'objects');
/** word w (0 map, 1 handler, 2 holder, 3 epoch) of entry e */
export const entry = (rt: Rt, c: IcContext, e: number, w: number): V => rt.loadTaggedField(rt.taggedConst(c.vector), objects() + 8 * (4 * e + w));
export const epochNow = (rt: Rt, c: IcContext): V => rt.loadTaggedField(rt.taggedConst(c.state), objects() + 8 * STATE.protoEpoch);
/** the tagged field at byte offset `off` (an i32 computed at run time) of the object at tagged pointer o */
export const fieldAddress = (rt: Rt, o: V, off: V): { addr: V; offset: number } => {
  const b = rt.b as unknown as B;
  return { addr: b['i32.add'](rt.address(o), b['i32.sub'](off, rt.int32(1))), offset: 0 };
};
export const range = (cls: string): [number, number] => {
  const t = runtimeClass(cls).types;
  return [t.first, t.last];
};

/** a stored value: tagged, a double (`f64`, a narrowed value: boxed only on the paths that need it), a tagged value known
 * to be a Smi (`smi`: no write barrier), or one known not to be a number (`other`: a Double field's or a double
 * element's path is the miss handler's) */
export type StoredValue = { tagged: V } | { f64: V } | { smi: V } | { other: V };

/** the Smi of double x when x is an int32 and not -0, else a jump to `no` */
export const smiOf = (rt: Rt, x: V, no: ReturnType<Rt['label']>): V => {
  const b = rt.b as unknown as B;
  const i = b['i32.trunc_sat_f64_s'](x);
  rt.branchOut(b['f64.ne'](b['f64.convert_i32_s'](i), x), no);
  rt.branchOut(b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](x), b['i64.const'](0n))), no);
  return rt.smiTag(i);
};

/** the kinds of inline-cache entries a site's compiled code handles (runtime/ics.rtq: the miss handler makes no other):
 * an own field of a fast-mode receiver; a property of a holder (a prototype, or a dictionary-mode receiver's own); a
 * constant (undefined: found nowhere); an addition (a store that transitions the receiver's map, in-object) */

/** `double` (CTK-JS-015 design-doc/01 §3.4, §4.4): the site's compiled code handles numbers in Double fields' boxes
 * and double elements inline (a profile saw HeapNumbers there); otherwise a box or a double element is the miss
 * handler's, and only Smis are inline (unprofiled code stays small: React's rung, diary) */
export const IC_KINDS = { ownField: 1, holder: 2, constant: 4, transition: 8, double: 16 } as const;
