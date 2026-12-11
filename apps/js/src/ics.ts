// ics.ts — inline caches in compiled code (CTK-JS-007 design-doc/01 §5): the mid sequences of the tjs ops named_load,
// named_store, global_load, keyed_load and keyed_store. Each compares the receiver's map with its site's entries in the
// program's feedback vector (an image FixedArray, four words per entry: runtime/ics.rtq) and, on a hit, loads or stores
// without a call; a miss calls the runtime's miss handler (cold), which does the generic access and fills an entry.
// Keyed accesses keep no entries: their fast path is an in-bounds element of fast elements, tested inline.
//
// The collector: every value here is used at once (a map, a handler, an address derived from a receiver); none lives
// across the miss handler's call, which is the only call, except in lowerConstruct, which marks its two (`tagged`). Stores into heap objects take the write barrier (gc.ts).

import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { fieldOffset, runtimeClass } from './rtq/classes.ts';
import { tagged, writeBarrier } from './rtq/gc.ts';
import { STATE } from './image.ts';
import { HEAP_NUMBER_MAP, root } from './rtq/heap.ts';
import type { Rt } from './rtq/lib.ts';

type V = AnyValue;
type B = Record<string, (...a: unknown[]) => V>;

/** the handler's bits (runtime/ics.rtq) */
const H = { properties: 1, holder: 2, constant: 4, transition: 8, receiverIsHolder: 16, double: 32 } as const;
/** the kinds of a site (whole.ts IC_KINDS) */
const K = { ownField: 1, holder: 2, constant: 4, transition: 8, double: 16 } as const;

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

const objects = () => fieldOffset('FixedArray', 'objects');
/** word w (0 map, 1 handler, 2 holder, 3 epoch) of entry e */
const entry = (rt: Rt, c: IcContext, e: number, w: number): V => rt.loadTaggedField(rt.taggedConst(c.vector), objects() + 8 * (4 * e + w));
const epochNow = (rt: Rt, c: IcContext): V => rt.loadTaggedField(rt.taggedConst(c.state), objects() + 8 * STATE.protoEpoch);
/** the tagged field at byte offset `off` (an i32 computed at run time) of the object at tagged pointer o */
const fieldAddress = (rt: Rt, o: V, off: V): { addr: V; offset: number } => {
  const b = rt.b as unknown as B;
  return { addr: b['i32.add'](rt.address(o), b['i32.sub'](off, rt.int32(1))), offset: 0 };
};
const range = (cls: string): [number, number] => {
  const t = runtimeClass(cls).types;
  return [t.first, t.last];
};

/** a narrowed load's result (CTK-JS-015 design-doc/01 §3.4): the f64 of a Double field's entry, and the tagged value
 * of every other path, which the caller untags (with its bailout) in the block it is given, then joins `f64` */
export interface Float64Load {
  tagged: V;
  f64: ReturnType<Rt['label']>;
}

/** a Double field's word w (a Smi, or a box the slot owns) as a double */
const doubleWord = (rt: Rt, w: V): V => {
  const done = rt.label('double_field', ['f64']);
  const box = rt.label('box');
  rt.branchOut((rt.b as unknown as B)['i32.eqz'](rt.isSmi(w)), box);
  rt.goto(done, rt.smiToFloat64(w));
  rt.bind(box);
  rt.goto(done, rt.heapNumberValue(w));
  return rt.bind(done)[0];
};

/** receiver.key: the length tests, then the entries; `miss` builds the call of the miss handler (and its throw test).
 * A Double field's box is never handed out (CTK-JS-015 design-doc/01 §3.2): a tagged load takes a Smi inline and leaves a
 * box to the miss handler, which copies it; a narrowed one (`float64`) reads the double, and gives the other paths' tagged
 * value to its caller. */
export function lowerNamedLoad(rt: Rt, c: IcContext, o: V, at: number, attrs: { entries: number; inline: number; kinds: number; length: string }, miss: () => V): V;
export function lowerNamedLoad(rt: Rt, c: IcContext, o: V, at: number, attrs: { entries: number; inline: number; kinds: number; length: string }, miss: () => V, float64: true): Float64Load;
export function lowerNamedLoad(rt: Rt, c: IcContext, o: V, at: number, attrs: { entries: number; inline: number; kinds: number; length: string }, miss: () => V, float64 = false): V | Float64Load {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('loaded', [T]);
  const doneF64 = float64 ? rt.label('loaded_f64', ['f64']) : null;
  const finish = (): V | Float64Load => {
    const [x] = rt.bind(done);
    return doneF64 ? { tagged: x, f64: doneF64 } : x;
  };
  const missed = rt.label('load_miss');
  rt.markCold(missed);
  rt.branchOut(rt.isSmi(o), missed);
  const map = rt.loadMap(o);
  if (attrs.length) {
    const type = rt.loadInt32Field(map, fieldOffset('Map', 'instanceType'));
    const [s0, s1] = range('String');
    const str = rt.label('string_length');
    rt.branchOut(rt.inRange(type, s0, s1), str);
    const arr = attrs.length !== 'string' ? rt.label('array_length') : null;
    if (arr) rt.branchOut(b['i32.eq'](type, rt.int32(range('JSArray')[0])), arr);
    const rest = rt.label('not_length');
    rt.goto(rest);
    rt.bind(str);
    rt.goto(done, rt.smiTag(rt.loadInt32Field(o, fieldOffset('String', 'length'))));
    if (arr) {
      rt.bind(arr);
      rt.goto(done, rt.loadTaggedField(o, fieldOffset('JSArray', 'length')));
    }
    rt.bind(rest);
    if (!attrs.entries) {
      rt.goto(missed);
      rt.bind(missed);
      rt.goto(done, miss());
      return finish();
    }
  }
  const k = attrs.kinds;
  for (let j = 0; j < attrs.inline; j++) {
    const e = at + j;
    const next = rt.label('next_entry');
    rt.branchOut(rt.compareTagged('ne', map, entry(rt, c, e, 0)), next);
    const h = rt.smiUntag(entry(rt, c, e, 1));
    const bit = (mask: number): V => b['i32.and'](h, rt.int32(mask));
    /** the field at the handler's offset of base, or of base's properties store; a Double field's word copied or read
     * as a double */
    const field = (base: V): void => {
      const at = (x: V) => fieldAddress(rt, x, b['i32.shr_u'](h, rt.int32(8)));
      if (doneF64) {
        const viaProperties = rt.label('via_properties');
        // narrowed: a Double field's double, every other field's value to the guard
        const word = rt.label('field_word', [T]);
        rt.branchOut(bit(H.properties), viaProperties);
        rt.goto(word, rt.load(at(base), T));
        rt.bind(viaProperties);
        rt.goto(word, rt.load(at(rt.loadTaggedField(base, fieldOffset('JSReceiver', 'properties'))), T));
        const [w] = rt.bind(word);
        const double = rt.label('double_field');
        rt.branchOut(bit(H.double), double);
        rt.goto(done, w);
        rt.bind(double);
        rt.goto(doneF64, doubleWord(rt, w));
        return;
      }
      // tagged: the word, in the object or in its properties store (one path: a select of the base); a Double field's
      // Smi is its value, its box is copied in a cold block (CopyDoubleBox, a call), never handed out. Every field of
      // integers is Double, so its loads stay on this path
      const w = rt.load(at(b.select(rt.loadTaggedField(base, fieldOffset('JSReceiver', 'properties')), base, bit(H.properties))), T);
      const copy = rt.label('copy_box');
      rt.markCold(copy);
      rt.branchOut(b['i32.and'](b['i32.ne'](bit(H.double), rt.int32(0)), b['i32.eqz'](rt.isSmi(w))), copy);
      rt.goto(done, w);
      rt.bind(copy);
      rt.goto(done, rt.call('CopyDoubleBox', w));
    };
    // an own field first (no epoch: the receiver's map fixes its layout), then a holder or a constant
    if (k & (K.holder | K.constant)) {
      const own = rt.label('own_field');
      rt.branchOut(b['i32.eqz'](bit(H.holder | H.constant)), own);
      rt.branchOut(rt.compareTagged('ne', epochNow(rt, c), entry(rt, c, e, 3)), missed);
      if (k & K.constant) {
        const constant = rt.label('constant');
        rt.branchOut(bit(H.constant), constant);
        const holder = rt.label('holder');
        rt.goto(holder);
        rt.bind(constant);
        rt.goto(done, entry(rt, c, e, 2));
        rt.bind(holder);
      }
      if (k & K.holder) {
        const holder = entry(rt, c, e, 2);
        // a dictionary-mode receiver's entry is this very object's
        rt.branchOut(b['i32.and'](b['i32.ne'](bit(H.receiverIsHolder), rt.int32(0)), rt.compareTagged('ne', o, holder)), missed);
        field(holder);
      } else rt.goto(missed);
      rt.bind(own);
    }
    // the entry may be a holder's or a constant (the miss handler makes every kind): those miss when not inline
    else rt.branchOut(bit(H.holder | H.constant), missed);
    if (k & K.ownField) field(o);
    else rt.goto(missed);
    rt.bind(next);
  }
  rt.goto(missed);
  rt.bind(missed);
  rt.goto(done, miss());
  return finish();
}

/** a stored value: tagged, a double (`f64`, a narrowed value: boxed only on the paths that need it), a tagged value known
 * to be a Smi (`smi`: no write barrier), or one known not to be a number (`other`: a Double field's or a double
 * element's path is the miss handler's) */
export type StoredValue = { tagged: V } | { f64: V } | { smi: V } | { other: V };

/** the Smi of double x when x is an int32 and not -0, else a jump to `no` */
const smiOf = (rt: Rt, x: V, no: ReturnType<Rt['label']>): V => {
  const b = rt.b as unknown as B;
  const i = b['i32.trunc_sat_f64_s'](x);
  rt.branchOut(b['f64.ne'](b['f64.convert_i32_s'](i), x), no);
  rt.branchOut(b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](x), b['i64.const'](0n))), no);
  return rt.smiTag(i);
};

/** receiver.key = value (or its definition): the entries, own fields and additions in-object (CTK-JS-015 design-doc/01
 * §3.4). A Double field takes a Smi over a Smi inline; a site of the `double` kind (a profile saw HeapNumbers stored,
 * or the value is a narrowed double) also writes a number into the field's box and allocates a new field's own box;
 * anything else is the miss handler's. `miss` takes the value tagged. Few blocks per site: every block of a large
 * function carries its live values (React's module function, diary). */
export function lowerNamedStore(rt: Rt, c: IcContext, o: V, value0: StoredValue, at: number, attrs: { entries: number; inline: number; kinds: number; define: number }, miss: (value: V) => void): void {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  // a double at a site that saw no HeapNumber stored: boxed once, here (one allocation, not one per path)
  const value: StoredValue = 'f64' in value0 && !(attrs.kinds & K.double) ? { tagged: rt.float64ToNumber(value0.f64) } : value0;
  const done = rt.label('stored');
  const missed = rt.label('store_miss');
  rt.markCold(missed);
  const f64 = 'f64' in value ? value.f64 : null;
  const smi = 'smi' in value ? value.smi : null;
  const other = 'other' in value ? value.other : null;
  const tagged = 'tagged' in value ? value.tagged : (smi ?? other);
  /** the value tagged: a double boxed where it is needed (an allocation: o is a root across it) */
  const taggedValue = (): V => (f64 === null ? tagged! : rt.float64ToNumber(f64));
  const doubles = (attrs.kinds & K.double) !== 0;
  const notSmi = (x: V): V => b['i32.eqz'](rt.isSmi(x));
  rt.branchOut(rt.isSmi(o), missed);
  const map = rt.loadMap(o);
  const k = attrs.kinds;
  for (let j = 0; j < attrs.inline; j++) {
    const e = at + j;
    const next = rt.label('next_entry');
    rt.branchOut(rt.compareTagged('ne', map, entry(rt, c, e, 0)), next);
    const h = rt.smiUntag(entry(rt, c, e, 1));
    const off = b['i32.shr_u'](h, rt.int32(8));
    const double = (): V => b['i32.ne'](b['i32.and'](h, rt.int32(H.double)), rt.int32(0));
    /** the field's address: in the receiver, or in its properties store (every receiver has one) */
    const fieldAt = (): { addr: V; offset: number } =>
      fieldAddress(rt, b.select(rt.loadTaggedField(o, fieldOffset('JSReceiver', 'properties')), o, b['i32.and'](h, rt.int32(H.properties))), off);
    const add = k & K.transition ? rt.label('add') : null;
    if (add) rt.branchOut(b['i32.ne'](b['i32.and'](h, rt.int32(H.transition)), rt.int32(0)), add);
    if (k & K.ownField) {
      const where = fieldAt();
      if (other !== null) {
        // not a number: a Double field is the miss handler's (it generalizes)
        rt.branchOut(double(), missed);
        rt.store(where, T, tagged!);
        writeBarrier(rt, where);
        rt.goto(done);
      } else {
        // a Double field's own paths are inline at every site (without them, unprofiled nbody's stores all missed);
        // a profile decides only an addition's new box (below)
        const taggedField = rt.label('tagged_field');
        rt.branchOut(b['i32.eqz'](double()), taggedField);
        // a Double field: a Smi over a Smi, a number into its box
        const w = rt.load(where, T);
        const box = rt.label('into_box');
        rt.branchOut(notSmi(w), box);
        if (f64 !== null) rt.store(where, T, smiOf(rt, f64, missed));
        else {
          if (smi === null) rt.branchOut(notSmi(tagged!), missed);
          rt.store(where, T, tagged!);
        }
        rt.goto(done);
        rt.bind(box);
        const into = { addr: rt.address(w), offset: fieldOffset('HeapNumber', 'value') - 1 };
        if (f64 !== null) rt.store(into, 'f64', f64);
        else if (smi !== null) rt.store(into, 'f64', rt.smiToFloat64(smi));
        else {
          const heap = rt.label('heap_number_value');
          rt.branchOut(notSmi(tagged!), heap);
          rt.store(into, 'f64', rt.smiToFloat64(tagged!));
          rt.goto(done);
          rt.bind(heap);
          rt.branchOut(b['i32.eqz'](rt.hasMap(tagged!, HEAP_NUMBER_MAP)), missed);
          rt.store(into, 'f64', rt.heapNumberValue(tagged!));
        }
        rt.goto(done);
        rt.bind(taggedField);
        if (f64 === null) {
          rt.store(where, T, tagged!);
          if (smi === null) writeBarrier(rt, where);
        } else {
          // the double boxed first: the field's address after the allocation
          const v = rt.float64ToNumber(f64);
          const after = fieldAt();
          rt.store(after, T, v);
          writeBarrier(rt, after);
        }
        rt.goto(done);
      }
    } else rt.goto(missed);
    if (add) {
      rt.bind(add);
      // an assignment's addition relies on the prototypes having no setter or read-only property of the key (the
      // epoch); a definition consults none
      if (!attrs.define) rt.branchOut(rt.compareTagged('ne', epochNow(rt, c), entry(rt, c, e, 3)), missed);
      // the word to store: a new Double field's own box (allocated before the map changes), a Smi, or the value
      let w: V;
      if (!doubles) {
        if (other !== null) rt.branchOut(double(), missed);
        else if (smi === null) rt.branchOut(b['i32.and'](double(), notSmi(tagged!)), missed);
        w = tagged!;
      } else {
        const word = rt.label('new_field_word', [T]);
        const doubleField = rt.label('new_double_field');
        rt.branchOut(double(), doubleField);
        rt.goto(word, taggedValue());
        rt.bind(doubleField);
        if (f64 !== null) {
          const box = rt.label('new_box');
          rt.goto(word, smiOf(rt, f64, box));
          rt.bind(box);
          rt.goto(word, rt.allocateHeapNumber(f64));
        } else if (smi !== null) rt.goto(word, smi);
        else {
          const box = rt.label('new_box');
          rt.branchOut(notSmi(tagged!), box);
          rt.goto(word, tagged!);
          rt.bind(box);
          rt.branchOut(b['i32.eqz'](rt.hasMap(tagged!, HEAP_NUMBER_MAP)), missed);
          rt.goto(word, rt.allocateHeapNumber(rt.heapNumberValue(tagged!)));
        }
        w = rt.bind(word)[0];
      }
      const mapAt = rt.at(o, 0);
      rt.store(mapAt, T, entry(rt, c, e, 2));
      writeBarrier(rt, mapAt);
      const where = fieldAddress(rt, o, off);
      rt.store(where, T, w);
      writeBarrier(rt, where);
      rt.goto(done);
    }
    rt.bind(next);
  }
  rt.goto(missed);
  rt.bind(missed);
  miss(taggedValue());
  rt.goto(done);
  rt.bind(done);
}

/** a global variable: its entry's dictionary slot of the global object while the epoch is the entry's */
export function lowerGlobalLoad(rt: Rt, c: IcContext, at: number, miss: () => V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('global', [T]);
  const missed = rt.label('global_miss');
  rt.markCold(missed);
  rt.branchOut(rt.compareTagged('ne', epochNow(rt, c), entry(rt, c, at, 3)), missed);
  const h = rt.smiUntag(entry(rt, c, at, 1));
  const d = rt.loadTaggedField(rt.taggedConst(c.global), fieldOffset('JSReceiver', 'properties'));
  rt.goto(done, rt.load(fieldAddress(rt, d, b['i32.shr_u'](h, rt.int32(8))), T));
  rt.bind(missed);
  rt.goto(done, miss());
  return rt.bind(done)[0];
}

/** V8's hole NaN (runtime/elements.rtq HoleNanBits), and the canonical NaN a double element holds instead of any other */
const HOLE_NAN = 0xfff7fffffff7ffffn;
const CANONICAL_NAN = NaN;

/** o's fast elements and the index k (an int32 when `int32`, else tagged) when o is a JSObject with fast elements and k
 * is below their capacity; else `missed`. The elements kind (CTK-JS-015 design-doc/01 §4.1: 0-3 a FixedArray, 4-5 a
 * FixedDoubleArray) is the caller's to dispatch on. The elements past an array's length are holes, so the store's
 * length bounds the index. */
function elementsOf(rt: Rt, o: V, key: V, int32: boolean, missed: ReturnType<Rt['label']>): { el: V; i: V; kind: V } {
  const b = rt.b as unknown as B;
  let i = key;
  if (!int32) {
    rt.branchOut(b['i32.eqz'](rt.isSmi(key)), missed);
    i = rt.smiUntag(key);
  }
  rt.branchOut(rt.isSmi(o), missed);
  const map = rt.loadMap(o);
  const [j0, j1] = range('JSObject');
  rt.branchOut(b['i32.eqz'](rt.inRange(rt.loadInt32Field(map, fieldOffset('Map', 'instanceType')), j0, j1)), missed);
  const kind = b['i32.and'](rt.loadInt32Field(map, fieldOffset('Map', 'bitField2')), rt.int32(15));
  // the dictionary kind (6) misses
  rt.branchOut(b['i32.gt_u'](kind, rt.int32(5)), missed);
  const el = rt.loadTaggedField(o, fieldOffset('JSObject', 'elements'));
  rt.branchOut(b['i32.ge_u'](i, rt.loadInt32Field(el, fieldOffset('FixedArrayBase', 'length'))), missed);
  return { el, i, kind };
}
const doubleElement = (rt: Rt, el: V, i: V) => rt.element(el, fieldOffset('FixedDoubleArray', 'values'), i, 8);

/** o[key]: an element of fast elements that is not a hole, as a value (a double element as a Number) or, for a
 * narrowed load fused with its guard (`float64`), a double element's f64 and every other path's tagged value (as
 * lowerNamedLoad's Float64Load); anything else `miss` */
export function lowerKeyedLoad(rt: Rt, o: V, key: V, int32: boolean, doubles: boolean, miss: () => V): V;
export function lowerKeyedLoad(rt: Rt, o: V, key: V, int32: boolean, doubles: boolean, miss: () => V, float64: true): Float64Load;
export function lowerKeyedLoad(rt: Rt, o: V, key: V, int32: boolean, doubles: boolean, miss: () => V, float64 = false): V | Float64Load {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('element', [T]);
  const doneF64 = float64 ? rt.label('element_f64', ['f64']) : null;
  const missed = rt.label('element_miss');
  rt.markCold(missed);
  const { el, i, kind } = elementsOf(rt, o, key, int32, missed);
  // a double element: read inline by a narrowed load or a `double` site (a profile saw HeapNumbers), else the miss
  // handler's (unprofiled code keeps the FixedArray path alone: CTK-JS-015 design-doc/01 §10.3)
  const inline = doubles || float64;
  const doubleKinds = inline ? rt.label('double_elements') : missed;
  rt.branchOut(b['i32.ge_u'](kind, rt.int32(4)), doubleKinds);
  const v = rt.load(rt.element(el, objects(), i, 8), T);
  rt.branchOut(rt.compareTagged('eq', v, rt.root('the_hole')), missed);
  rt.goto(done, v);
  if (!inline) {
    rt.bind(missed);
    rt.goto(done, miss());
    return rt.bind(done)[0];
  }
  rt.bind(doubleKinds);
  const bits = rt.load(doubleElement(rt, el, i), 'i64');
  rt.branchOut(b['i64.eq'](bits, b['i64.const'](BigInt.asIntN(64, HOLE_NAN))), missed);
  const d = b['f64.reinterpret_i64'](bits);
  if (doneF64) rt.goto(doneF64, d);
  else rt.goto(done, rt.float64ToNumber(d));
  rt.bind(missed);
  rt.goto(done, miss());
  const [x] = rt.bind(done);
  return doneF64 ? { tagged: x, f64: doneF64 } : x;
}

/** o[key] = value: an element of fast elements that is there (a hole is an addition, which consults the prototypes:
 * elements.rtq SetElement), when the value fits the kind (CTK-JS-015 design-doc/01 §4.4): a Smi kind takes a Smi (with
 * no barrier), a double kind a number (a NaN canonical), a tagged kind anything; anything else `miss`, with the value
 * tagged (the runtime makes the kind more general) */
export function lowerKeyedStore(rt: Rt, o: V, key: V, value0: StoredValue, int32: boolean, doubles0: boolean, miss: (value: V) => void): void {
  // a double at a site that saw no HeapNumber stored: boxed once, here (as named stores)
  const value: StoredValue = 'f64' in value0 && !doubles0 ? { tagged: rt.float64ToNumber(value0.f64) } : value0;
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('element_stored');
  const missed = rt.label('element_store_miss');
  rt.markCold(missed);
  const f64 = 'f64' in value ? value.f64 : null;
  const smi = 'smi' in value ? value.smi : null;
  const other = 'other' in value ? value.other : null;
  const tagged = 'tagged' in value ? value.tagged : (smi ?? other);
  const taggedValue = (): V => (f64 === null ? tagged! : rt.float64ToNumber(f64));
  const { el, i, kind } = elementsOf(rt, o, key, int32, missed);
  // the double kinds inline for a narrowed double or a `double` site, else the miss handler's
  const inline = doubles0 && other === null;
  const doubles = inline ? rt.label('double_elements') : missed;
  const taggedKinds = other === null ? rt.label('tagged_elements') : missed;
  rt.branchOut(b['i32.ge_u'](kind, rt.int32(4)), doubles);
  if (other !== null) rt.branchOut(b['i32.lt_u'](kind, rt.int32(2)), missed);
  else rt.branchOut(b['i32.ge_u'](kind, rt.int32(2)), taggedKinds);
  // the Smi kinds: a Smi, stored with no barrier (a Smi is not a pointer)
  if (other === null) {
    const at = rt.element(el, objects(), i, 8);
    rt.branchOut(rt.compareTagged('eq', rt.load(at, T), rt.root('the_hole')), missed);
    if (f64 !== null) rt.store(at, T, smiOf(rt, f64, missed));
    else {
      if (smi === null) rt.branchOut(b['i32.eqz'](rt.isSmi(tagged!)), missed);
      rt.store(at, T, tagged!);
    }
    rt.goto(done);
  }
  if (other === null) rt.bind(taggedKinds);
  {
    rt.branchOut(rt.compareTagged('eq', rt.load(rt.element(el, objects(), i, 8), T), rt.root('the_hole')), missed);
    // a double boxed first (it may allocate: the store's address after it)
    const v = taggedValue();
    const at = rt.element(rt.loadTaggedField(o, fieldOffset('JSObject', 'elements')), objects(), i, 8);
    rt.store(at, T, v);
    if (smi === null) writeBarrier(rt, at);
    rt.goto(done);
  }
  if (inline) rt.bind(doubles);
  if (inline) {
    const at = doubleElement(rt, el, i);
    rt.branchOut(b['i64.eq'](rt.load(at, 'i64'), b['i64.const'](BigInt.asIntN(64, HOLE_NAN))), missed);
    let d: V;
    if (f64 !== null) {
      const nan = rt.label('nan');
      const join = rt.label('canonical', ['f64']);
      rt.branchOut(b['f64.ne'](f64, f64), nan);
      rt.goto(join, f64);
      rt.bind(nan);
      rt.goto(join, rt.float64(CANONICAL_NAN));
      d = rt.bind(join)[0];
    } else if (smi !== null) d = rt.smiToFloat64(smi);
    else {
      const join = rt.label('element_double', ['f64']);
      const heap = rt.label('heap_number');
      rt.branchOut(b['i32.eqz'](rt.isSmi(tagged!)), heap);
      rt.goto(join, rt.smiToFloat64(tagged!));
      rt.bind(heap);
      rt.branchOut(b['i32.eqz'](rt.hasMap(tagged!, HEAP_NUMBER_MAP)), missed);
      const x = rt.heapNumberValue(tagged!);
      const nan = rt.label('nan');
      rt.branchOut(b['f64.ne'](x, x), nan);
      rt.goto(join, x);
      rt.bind(nan);
      rt.goto(join, rt.float64(CANONICAL_NAN));
      d = rt.bind(join)[0];
    }
    rt.store(at, 'f64', d);
    rt.goto(done);
  }
  rt.bind(missed);
  miss(taggedValue());
  rt.goto(done);
  rt.bind(done);
}

/** s.charCodeAt(i) when the callee is the built-in, s a flat string (sequential, or a cons string already flattened:
 * its second part empty) and i an index in it: the code unit as a Smi; anything else `slow`, the call */
export function lowerCharCodeAt(rt: Rt, c: IcContext, callee: V, s: V, index: V, int32: boolean, slow: () => V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('char_code', [T]);
  const missed = rt.label('char_code_call');
  rt.markCold(missed);
  rt.branchOut(rt.compareTagged('ne', callee, rt.taggedConst(c.functionOf('StringPrototypeCharCodeAt'))), missed);
  let i = index;
  if (!int32) {
    rt.branchOut(b['i32.eqz'](rt.isSmi(index)), missed);
    i = rt.smiUntag(index);
  }
  rt.branchOut(rt.isSmi(s), missed);
  const typeOf = (x: V): V => rt.loadInt32Field(rt.loadMap(x), fieldOffset('Map', 'instanceType'));
  const [s0, s1] = range('String');
  const type = typeOf(s);
  rt.branchOut(b['i32.eqz'](rt.inRange(type, s0, s1)), missed);
  rt.branchOut(b['i32.ge_u'](i, rt.loadInt32Field(s, fieldOffset('String', 'length'))), missed);
  // a flattened cons string: its first part
  const flat = rt.label('flat', [T]);
  const cons = rt.label('cons');
  const one = range('ConsOneByteString')[0];
  const two = range('ConsTwoByteString')[0];
  rt.branchOut(b['i32.or'](b['i32.eq'](type, rt.int32(one)), b['i32.eq'](type, rt.int32(two))), cons);
  rt.goto(flat, s);
  rt.bind(cons);
  rt.branchOut(b['i32.ne'](rt.loadInt32Field(rt.loadTaggedField(s, fieldOffset('ConsOneByteString', 'second')), fieldOffset('String', 'length')), rt.int32(0)), missed);
  rt.goto(flat, rt.loadTaggedField(s, fieldOffset('ConsOneByteString', 'first')));
  const [f] = rt.bind(flat);
  const t = typeOf(f);
  const twoByte = rt.label('two_byte');
  const [o0, o1] = range('SeqOneByteString');
  const [t0, t1] = range('SeqTwoByteString');
  rt.branchOut(rt.inRange(t, t0, t1), twoByte);
  rt.branchOut(b['i32.eqz'](rt.inRange(t, o0, o1)), missed);
  rt.goto(done, rt.smiTag(rt.load(rt.element(f, fieldOffset('SeqOneByteString', 'chars'), i, 1), 'u8')));
  rt.bind(twoByte);
  rt.goto(done, rt.smiTag(rt.load(rt.element(f, fieldOffset('SeqTwoByteString', 'chars'), i, 2), 'u16')));
  rt.bind(missed);
  rt.goto(done, slow());
  return rt.bind(done)[0];
}

/** `{}` inline: the `{}` map's instance size (the JSObject header and four in-object slots) bumped from the allocation
 * space, the map, the empty properties and elements, the slots Smi 0 (AllocateEmptyObject's object, without the call).
 * The object is new, so its stores need no write barrier. */
export function lowerEmptyObject(rt: Rt, c: IcContext): V {
  const T = rt.module.tagged;
  const word = rt.tagging.fieldSize;
  const header = fieldOffset('JSObject', 'elements') + word;
  const size = header + 4 * word;
  const at = rt.allocate(rt.int32(size));
  rt.store({ addr: at, offset: 0 }, T, rt.taggedConst(c.emptyObjectMap));
  const empty = rt.root('empty_fixed_array');
  rt.store({ addr: at, offset: fieldOffset('JSObject', 'properties') }, T, empty);
  rt.store({ addr: at, offset: fieldOffset('JSObject', 'elements') }, T, empty);
  for (let k = header; k < size; k += word) rt.store({ addr: at, offset: k }, T, rt.taggedConst(0));
  return rt.tagPointer(at);
}

/** the instance types of JSReceivers (an object a constructor returns instead of its new one) */
export const receiverRange = (): [number, number] => range('JSReceiver');

/** the new object of `new F` for a closure F of a function of the program (CTK-JS-017 D6, whole.ts): allocated inline
 * from F's initial map (the words past the map 0, then the empty properties and elements), the map made by InitialMap
 * when F has none yet (cold). The object is new: its stores need no write barrier until it is published */
/** F's initial map: its prototypeOrInitialMap word when that is a map, else InitialMap's (cold: it makes one) */
function initialMap(rt: Rt, callee: V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const known = rt.label('initial_map', [T]);
  const make = rt.label('make_initial_map');
  rt.markCold(make);
  const word = rt.loadTaggedField(callee, fieldOffset('JSFunction', 'prototypeOrInitialMap'));
  rt.branchOut(rt.isSmi(word), make);
  const [m0, m1] = range('Map');
  rt.branchOut(b['i32.eqz'](rt.inRange(rt.loadInt32Field(rt.loadMap(word), fieldOffset('Map', 'instanceType')), m0, m1)), make);
  rt.goto(known, word);
  rt.bind(make);
  rt.goto(known, rt.call('InitialMap', callee));
  // the map lives across the allocation: a root
  return tagged(rt.bind(known)[0]);
}

/** a virtual object's additions by assignment (CTK-JS-017 D7, tjs addition_guard): per key, its entry at `at + i`
 * holds the object's root map at the current epoch, else CheckAddition (cold) says whether the addition is plain and
 * fills the entry; `fail` bails out when it is not */
export function lowerAdditionGuard(rt: Rt, c: IcContext, callee: V | null, at: number, keys: number[], fail: (bad: V) => void): void {
  const b = rt.b as unknown as B;
  const map = callee ? initialMap(rt, callee) : rt.taggedConst(c.emptyObjectMap);
  keys.forEach((key, i) => {
    const ok = rt.label('addition_ok');
    const slow = rt.label('check_addition');
    rt.markCold(slow);
    const hit = b['i32.and'](rt.compareTagged('eq', map, entry(rt, c, at + i, 0)), rt.compareTagged('eq', epochNow(rt, c), entry(rt, c, at + i, 3)));
    rt.branch(hit, ok, slow);
    rt.bind(slow);
    const allowed = rt.call('CheckAddition', map, rt.taggedConst(key), rt.taggedConst(c.vector), rt.int32(at + i));
    fail(b['i32.eqz'](allowed));
    rt.goto(ok);
    rt.bind(ok);
  });
}

export function lowerNewReceiver(rt: Rt, callee: V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const map = initialMap(rt, callee);
  const size = rt.loadInt32Field(map, fieldOffset('Map', 'instanceSize'));
  const at = rt.allocate(size);
  rt.store({ addr: at, offset: 0 }, T, map);
  rt.fillWords(b['i32.add'](at, rt.int32(rt.tagging.fieldSize)), b['i32.add'](at, size), rt.taggedConst(0));
  const empty = rt.root('empty_fixed_array');
  rt.store({ addr: at, offset: fieldOffset('JSObject', 'properties') }, T, empty);
  rt.store({ addr: at, offset: fieldOffset('JSObject', 'elements') }, T, empty);
  return rt.tagPointer(at);
}

/** `new F(...args)` when F is a non-builtin JSFunction constructor whose initial map exists and new.target is F: the
 * receiver allocated inline from the initial map (Construct's AllocateJSObjectFromMap), F's code called through
 * CallFunction with it, and the result an object F returned or the receiver; anything else `slow` (Construct). The
 * value is the exception sentinel when the call threw (`threw` tests it). The receiver lives across the call: the root
 * pass spills it like any tagged value. */
export function lowerConstruct(rt: Rt, callee: V, newTarget: V, args: V[], threw: (r: V) => V, slow: () => V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('constructed', [T]);
  const missed = rt.label('construct_generic');
  rt.markCold(missed);
  rt.branchOut(rt.compareTagged('ne', callee, newTarget), missed);
  rt.branchOut(rt.isSmi(callee), missed);
  const fmap = rt.loadMap(callee);
  const [f0, f1] = range('JSFunction');
  rt.branchOut(b['i32.eqz'](rt.inRange(rt.loadInt32Field(fmap, fieldOffset('Map', 'instanceType')), f0, f1)), missed);
  // a constructor (the map's bit 2), not a builtin (its shared function info's flag 8)
  rt.branchOut(b['i32.eqz'](b['i32.and'](rt.loadInt32Field(fmap, fieldOffset('Map', 'bitField')), rt.int32(2))), missed);
  const sfi = rt.loadTaggedField(callee, fieldOffset('JSFunction', 'shared'));
  rt.branchOut(b['i32.ne'](b['i32.and'](rt.loadInt32Field(sfi, fieldOffset('SharedFunctionInfo', 'flags')), rt.int32(8)), rt.int32(0)), missed);
  // the map lives across the allocation and the receiver across the call: both roots (tagged) for the root pass
  const map = tagged(rt.loadTaggedField(callee, fieldOffset('JSFunction', 'prototypeOrInitialMap')));
  rt.branchOut(rt.isSmi(map), missed);
  const [m0, m1] = range('Map');
  rt.branchOut(b['i32.eqz'](rt.inRange(rt.loadInt32Field(rt.loadMap(map), fieldOffset('Map', 'instanceType')), m0, m1)), missed);
  // AllocateFromMap and AllocateJSObjectFromMap, inline: the words past the map 0, then the empty stores
  const size = rt.loadInt32Field(map, fieldOffset('Map', 'instanceSize'));
  const at = rt.allocate(size);
  rt.store({ addr: at, offset: 0 }, T, map);
  rt.fillWords(b['i32.add'](at, rt.int32(rt.tagging.fieldSize)), b['i32.add'](at, size), rt.taggedConst(0));
  const empty = rt.root('empty_fixed_array');
  rt.store({ addr: at, offset: fieldOffset('JSObject', 'properties') }, T, empty);
  rt.store({ addr: at, offset: fieldOffset('JSObject', 'elements') }, T, empty);
  const receiver = tagged(rt.tagPointer(at));
  const r = rt.callJS(callee, receiver, args, newTarget);
  const object = rt.label('construct_object');
  const primitive = rt.label('construct_primitive');
  rt.branchOut(threw(r), object);
  rt.branchOut(rt.isSmi(r), primitive);
  const [r0, r1] = range('JSReceiver');
  rt.branch(rt.inRange(rt.loadInt32Field(rt.loadMap(r), fieldOffset('Map', 'instanceType')), r0, r1), object, primitive);
  rt.bind(object);
  rt.goto(done, r);
  rt.bind(primitive);
  rt.goto(done, receiver);
  rt.bind(missed);
  rt.goto(done, slow());
  return rt.bind(done)[0];
}

/** a + b at a site whose profile saw strings alone added (CTK-JS-015 design-doc/01 §6.2): two non-empty one-byte strings
 * of 13 or more code units together (StringAdd's ConsMinLength) are a ConsOneByteString allocated inline (map, hash 0,
 * length, first, second); two other strings `add` (StringAdd); anything else `generic` (GenericAdd). A wrong profile
 * costs the tests, never a bailout. */
export function lowerStringAdd(rt: Rt, x: V, y: V, add: () => V, generic: () => V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('string_added', [T]);
  const slow = rt.label('string_add_generic');
  const call = rt.label('string_add_call');
  rt.markCold(slow);
  rt.branchOut(b['i32.or'](rt.isSmi(x), rt.isSmi(y)), slow);
  const tx = rt.instanceType(x, fieldOffset('Map', 'instanceType'));
  const ty = rt.instanceType(y, fieldOffset('Map', 'instanceType'));
  const [s0, s1] = range('String');
  rt.branchOut(b['i32.eqz'](b['i32.and'](rt.inRange(tx, s0, s1), rt.inRange(ty, s0, s1))), slow);
  const [o0, o1] = range('OneByteString');
  rt.branchOut(b['i32.eqz'](b['i32.and'](rt.inRange(tx, o0, o1), rt.inRange(ty, o0, o1))), call);
  const lx = rt.loadInt32Field(x, fieldOffset('String', 'length'));
  const ly = rt.loadInt32Field(y, fieldOffset('String', 'length'));
  const n = b['i32.add'](lx, ly);
  // an empty side (StringAdd gives the other), a short sum (a sequential copy) or one past the longest string: the call
  rt.branchOut(b['i32.or'](b['i32.or'](b['i32.eqz'](lx), b['i32.eqz'](ly)), b['i32.or'](b['i32.lt_u'](n, rt.int32(13)), b['i32.gt_u'](n, rt.int32(536870888)))), call);
  const size = fieldOffset('ConsOneByteString', 'second') + rt.tagging.fieldSize;
  const at = rt.allocate(rt.int32(size));
  rt.store({ addr: at, offset: 0 }, T, rt.taggedConst(root('ConsOneByteString')));
  rt.store({ addr: at, offset: fieldOffset('Name', 'hashField') }, 'i32', rt.int32(0));
  rt.store({ addr: at, offset: fieldOffset('String', 'length') }, 'i32', n);
  rt.store({ addr: at, offset: fieldOffset('ConsOneByteString', 'first') }, T, x);
  rt.store({ addr: at, offset: fieldOffset('ConsOneByteString', 'second') }, T, y);
  rt.goto(done, rt.tagPointer(at));
  rt.bind(call);
  rt.goto(done, add());
  rt.bind(slow);
  rt.goto(done, generic());
  return rt.bind(done)[0];
}

// ---------------------------------------------------------------- split accesses (CTK-JS-018 §4.7)
/** a map cell: its first word's index in the cells array, and whether its claim depends on the epoch */
export interface CellRef {
  index: number;
  epoch: boolean;
}
/** word w of the cells array */
export const cellWord = (rt: Rt, c: IcContext, w: number): V => rt.loadTaggedField(rt.taggedConst(c.cells), objects() + 8 * w);

/** 1 when o's map is cell's map (and the epoch the cell's, when its claim needs it); `map` is o's map */
export function cellHit(rt: Rt, c: IcContext, map: V, cell: CellRef): V {
  const b = rt.b as unknown as B;
  const same = rt.compareTagged('eq', map, cellWord(rt, c, cell.index));
  return cell.epoch ? b['i32.and'](same, rt.compareTagged('eq', epochNow(rt, c), cellWord(rt, c, cell.index + 1))) : same;
}

/** check_maps: o's map one of the cells' (a Smi or a map none holds: the cold fill, FillMapCell with `set`, the cells'
 * indices; -1 from it is `fail`, a bailout) */
export function lowerCheckMaps(rt: Rt, c: IcContext, o: V, cells: CellRef[], set: number, fail: (bad: V) => void): void {
  const b = rt.b as unknown as B;
  const ok = rt.label('maps_ok');
  const fill = rt.label('fill_map_cell');
  rt.markCold(fill);
  rt.branchOut(rt.isSmi(o), fill);
  const map = rt.loadMap(o);
  for (const cell of cells) rt.branchOut(cellHit(rt, c, map, cell), ok);
  rt.goto(fill);
  rt.bind(fill);
  const r = rt.call('FillMapCell', o, rt.taggedConst(set));
  fail(b['i32.lt_s'](r, rt.int32(0)));
  rt.goto(ok);
  rt.bind(ok);
}

/** load_field: the word at `offset` of o or of its properties store; a Double field's value as an f64 (a Smi's, or its
 * box's) */
export function lowerLoadField(rt: Rt, o: V, space: string, offset: number, double: boolean): V {
  const base = space === 'properties' ? rt.loadTaggedField(o, fieldOffset('JSReceiver', 'properties')) : o;
  const w = rt.loadTaggedField(base, offset);
  return double ? doubleWord(rt, w) : w;
}

/** store_field: value into the field at `offset` of o or of its properties store. A Tagged field: the word, and the
 * barrier unless the value is a Smi. A Double field takes a number: into its box when it has one, a Smi over a Smi, a
 * new box for a HeapNumber over a Smi; anything else `fail` (a bailout: the runtime generalizes the field) */
export function lowerStoreField(rt: Rt, o: V, value: StoredValue, space: string, offset: number, double: boolean, fail: (bad: V) => void): void {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const where = (): { addr: V; offset: number } => rt.at(space === 'properties' ? rt.loadTaggedField(o, fieldOffset('JSReceiver', 'properties')) : o, offset);
  const f64 = 'f64' in value ? value.f64 : null;
  const smi = 'smi' in value ? value.smi : null;
  const other = 'other' in value ? value.other : null;
  const tagged = 'tagged' in value ? value.tagged : (smi ?? other);
  if (!double) {
    // a double boxed first: the field's address after the allocation
    const x = f64 !== null ? rt.float64ToNumber(f64) : tagged!;
    const at = where();
    rt.store(at, T, x);
    if (smi === null) writeBarrier(rt, at);
    return;
  }
  if (other !== null) {
    fail(rt.int32(1));
    return;
  }
  const done = rt.label('field_stored');
  const at = where();
  const w = rt.load(at, T);
  const box = rt.label('into_box');
  rt.branchOut(b['i32.eqz'](rt.isSmi(w)), box);
  // the field holds a Smi: a Smi value over it, else a new box
  const fresh = rt.label('new_box', ['f64']);
  if (f64 !== null) {
    const notSmi = rt.label('not_smi');
    rt.store(at, T, smiOf(rt, f64, notSmi));
    rt.goto(done);
    rt.bind(notSmi);
    rt.goto(fresh, f64);
  } else if (smi !== null) {
    rt.store(at, T, smi);
    rt.goto(done);
  } else {
    const heap = rt.label('heap_value');
    rt.branchOut(b['i32.eqz'](rt.isSmi(tagged!)), heap);
    rt.store(at, T, tagged!);
    rt.goto(done);
    rt.bind(heap);
    fail(b['i32.eqz'](rt.hasMap(tagged!, HEAP_NUMBER_MAP)));
    rt.goto(fresh, rt.heapNumberValue(tagged!));
  }
  // the box this field owns, allocated, then stored (o is a root across the allocation)
  const [d] = rt.bind(fresh);
  const nb = rt.allocateHeapNumber(d!);
  const after = where();
  rt.store(after, T, nb);
  writeBarrier(rt, after);
  rt.goto(done);
  // the field's box: the number written into it
  rt.bind(box);
  const into = { addr: rt.address(w), offset: fieldOffset('HeapNumber', 'value') - 1 };
  if (f64 !== null) rt.store(into, 'f64', f64);
  else if (smi !== null) rt.store(into, 'f64', rt.smiToFloat64(smi));
  else {
    const heap = rt.label('heap_number_value');
    rt.branchOut(b['i32.eqz'](rt.isSmi(tagged!)), heap);
    rt.store(into, 'f64', rt.smiToFloat64(tagged!));
    rt.goto(done);
    rt.bind(heap);
    fail(b['i32.eqz'](rt.hasMap(tagged!, HEAP_NUMBER_MAP)));
    rt.store(into, 'f64', rt.heapNumberValue(tagged!));
  }
  rt.goto(done);
  rt.bind(done);
}

/** store_transition: the addition of an in-object field at `offset` whose target map is `target` (the cell's word): a
 * Double field's word first (a Smi, or a new box; anything but a number `fail`s), then the map and the field */
export function lowerStoreTransition(rt: Rt, o: V, value: StoredValue, target: () => V, offset: number, double: boolean, fail: (bad: V) => void): void {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const f64 = 'f64' in value ? value.f64 : null;
  const smi = 'smi' in value ? value.smi : null;
  const other = 'other' in value ? value.other : null;
  const tagged = 'tagged' in value ? value.tagged : (smi ?? other);
  let w: V;
  if (!double) w = f64 !== null ? rt.float64ToNumber(f64) : tagged!;
  else if (other !== null) {
    fail(rt.int32(1));
    w = tagged!;
  } else if (smi !== null) w = smi;
  else {
    const word = rt.label('new_field_word', [T]);
    const box = rt.label('new_box');
    if (f64 !== null) {
      rt.goto(word, smiOf(rt, f64, box));
      rt.bind(box);
      rt.goto(word, rt.allocateHeapNumber(f64));
    } else {
      rt.branchOut(b['i32.eqz'](rt.isSmi(tagged!)), box);
      rt.goto(word, tagged!);
      rt.bind(box);
      fail(b['i32.eqz'](rt.hasMap(tagged!, HEAP_NUMBER_MAP)));
      rt.goto(word, rt.allocateHeapNumber(rt.heapNumberValue(tagged!)));
    }
    w = rt.bind(word)[0]!;
  }
  const mapAt = rt.at(o, 0);
  rt.store(mapAt, T, target());
  writeBarrier(rt, mapAt);
  const at = rt.at(o, offset);
  rt.store(at, T, w);
  if (smi === null) writeBarrier(rt, at);
}
