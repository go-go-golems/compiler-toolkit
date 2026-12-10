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
import { HEAP_NUMBER_MAP } from './rtq/heap.ts';
import type { Rt } from './rtq/lib.ts';

type V = AnyValue;
type B = Record<string, (...a: unknown[]) => V>;

/** the handler's bits (runtime/ics.rtq) */
const H = { properties: 1, holder: 2, constant: 4, transition: 8, receiverIsHolder: 16, double: 32 } as const;
/** the kinds of a site (whole.ts IC_KINDS) */
const K = { ownField: 1, holder: 2, constant: 4, transition: 8 } as const;

export interface IcContext {
  /** the feedback vector's tagged pointer, and the runtime state's (whose slot STATE.protoEpoch is the epoch) */
  vector: number;
  state: number;
  /** the global object's tagged pointer */
  global: number;
  /** String.prototype.charCodeAt's JSFunction (an image object), or 0 */
  charCodeAt: number;
  /** the `{}` map (an image object: it never moves): four in-object slots, prototype Object.prototype */
  emptyObjectMap: number;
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
 * A Double field's box is never handed out (CTK-JS-015 design-doc/01 §3.2): a tagged load copies it (CopyDoubleBox, a
 * call); a narrowed one (`float64`) reads the double from it, and gives the other paths' tagged value to its caller. */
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
      const word = rt.label('field_word', [T]);
      const viaProperties = rt.label('via_properties');
      rt.branchOut(bit(H.properties), viaProperties);
      rt.goto(word, rt.load(fieldAddress(rt, base, b['i32.shr_u'](h, rt.int32(8))), T));
      rt.bind(viaProperties);
      rt.goto(word, rt.load(fieldAddress(rt, rt.loadTaggedField(base, fieldOffset('JSReceiver', 'properties')), b['i32.shr_u'](h, rt.int32(8))), T));
      const [w] = rt.bind(word);
      const double = rt.label('double_field');
      rt.branchOut(bit(H.double), double);
      rt.goto(done, w);
      rt.bind(double);
      if (doneF64) rt.goto(doneF64, doubleWord(rt, w));
      else {
        const box = rt.label('copy_box');
        rt.branchOut(b['i32.eqz'](rt.isSmi(w)), box);
        rt.goto(done, w);
        rt.bind(box);
        rt.goto(done, rt.call('CopyDoubleBox', w));
      }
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

/** a stored value: tagged, or a double (`f64`, a narrowed value: boxed only on the paths that need it, CTK-JS-015
 * design-doc/01 §3.4) */
export type StoredValue = { tagged: V } | { f64: V };

/** the Smi of double x when x is an int32 and not -0, else a jump to `no` */
const smiOf = (rt: Rt, x: V, no: ReturnType<Rt['label']>): V => {
  const b = rt.b as unknown as B;
  const i = b['i32.trunc_sat_f64_s'](x);
  rt.branchOut(b['f64.ne'](b['f64.convert_i32_s'](i), x), no);
  rt.branchOut(b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](x), b['i64.const'](0n))), no);
  return rt.smiTag(i);
};

/** receiver.key = value (or its definition): the entries, own fields and additions in-object. A Double field's box is
 * written in place; a Smi stored as it is; a new box only for a new field (CTK-JS-015 design-doc/01 §3.4). `miss` takes
 * the value tagged. */
export function lowerNamedStore(rt: Rt, c: IcContext, o: V, value: StoredValue, at: number, attrs: { entries: number; inline: number; kinds: number; define: number }, miss: (value: V) => void): void {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('stored');
  const missed = rt.label('store_miss');
  rt.markCold(missed);
  const f64 = 'f64' in value ? value.f64 : null;
  /** the value tagged: a double boxed where it is needed (an allocation: o is a root across it) */
  const taggedValue = (): V => (f64 === null ? (value as { tagged: V }).tagged : rt.float64ToNumber(f64));
  rt.branchOut(rt.isSmi(o), missed);
  const map = rt.loadMap(o);
  const k = attrs.kinds;
  for (let j = 0; j < attrs.inline; j++) {
    const e = at + j;
    const next = rt.label('next_entry');
    rt.branchOut(rt.compareTagged('ne', map, entry(rt, c, e, 0)), next);
    const h = rt.smiUntag(entry(rt, c, e, 1));
    const off = b['i32.shr_u'](h, rt.int32(8));
    const double = (): V => b['i32.and'](h, rt.int32(H.double));
    const add = k & K.transition ? rt.label('add') : null;
    if (add) rt.branchOut(b['i32.ne'](b['i32.and'](h, rt.int32(H.transition)), rt.int32(0)), add);
    if (k & K.ownField) {
      // the field's base: the receiver, or its properties store (read after any allocation)
      const baseOf = (): V => {
        const r = rt.label('field_base', [T]);
        const viaProperties = rt.label('via_properties');
        rt.branchOut(b['i32.and'](h, rt.int32(H.properties)), viaProperties);
        rt.goto(r, o);
        rt.bind(viaProperties);
        rt.goto(r, rt.loadTaggedField(o, fieldOffset('JSReceiver', 'properties')));
        return rt.bind(r)[0];
      };
      const tagged = rt.label('tagged_field');
      rt.branchOut(b['i32.eqz'](double()), tagged);
      // a Double field: the box's double written, or a Smi stored over a Smi
      {
        const where = fieldAddress(rt, baseOf(), off);
        const w = rt.load(where, T);
        const box = rt.label('into_box');
        rt.branchOut(b['i32.eqz'](rt.isSmi(w)), box);
        if (f64 !== null) rt.store(where, T, smiOf(rt, f64, missed));
        else {
          const v = (value as { tagged: V }).tagged;
          rt.branchOut(b['i32.eqz'](rt.isSmi(v)), missed);
          rt.store(where, T, v);
        }
        rt.goto(done);
        rt.bind(box);
        const into = { addr: rt.address(w), offset: fieldOffset('HeapNumber', 'value') - 1 };
        if (f64 !== null) rt.store(into, 'f64', f64);
        else {
          const v = (value as { tagged: V }).tagged;
          const heap = rt.label('heap_number_value');
          rt.branchOut(b['i32.eqz'](rt.isSmi(v)), heap);
          rt.store(into, 'f64', rt.smiToFloat64(v));
          rt.goto(done);
          rt.bind(heap);
          rt.branchOut(b['i32.eqz'](rt.hasMap(v, HEAP_NUMBER_MAP)), missed);
          rt.store(into, 'f64', rt.heapNumberValue(v));
        }
        rt.goto(done);
      }
      rt.bind(tagged);
      {
        const v = taggedValue();
        const where = fieldAddress(rt, baseOf(), off);
        rt.store(where, T, v);
        writeBarrier(rt, where);
        rt.goto(done);
      }
    } else rt.goto(missed);
    if (add) {
      rt.bind(add);
      // an assignment's addition relies on the prototypes having no setter or read-only property of the key (the
      // epoch); a definition consults none
      if (!attrs.define) rt.branchOut(rt.compareTagged('ne', epochNow(rt, c), entry(rt, c, e, 3)), missed);
      // the word to store: a new Double field's own box (allocated before the map changes), else the value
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
      } else {
        const v = (value as { tagged: V }).tagged;
        const box = rt.label('new_box');
        rt.branchOut(b['i32.eqz'](rt.isSmi(v)), box);
        rt.goto(word, v);
        rt.bind(box);
        rt.branchOut(b['i32.eqz'](rt.hasMap(v, HEAP_NUMBER_MAP)), missed);
        rt.goto(word, rt.allocateHeapNumber(rt.heapNumberValue(v)));
      }
      const [w] = rt.bind(word);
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

/** the element of o at index k (an int32 when `int32`, else tagged) when o is a JSObject with fast elements and the
 * element is there; else `miss`. The element at k for a store too (`value`): stored when it is there (not a hole) */
function elementAccess(rt: Rt, o: V, key: V, int32: boolean, missed: ReturnType<Rt['label']>): { addr: V; offset: number } {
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
  // packed or holey elements (bitField2's bits 0-3: 0, 1), whose store is a FixedArray
  rt.branchOut(b['i32.gt_u'](b['i32.and'](rt.loadInt32Field(map, fieldOffset('Map', 'bitField2')), rt.int32(15)), rt.int32(1)), missed);
  const el = rt.loadTaggedField(o, fieldOffset('JSObject', 'elements'));
  // the elements past an array's length are holes (elements.rtq), so the store's length bounds the index
  rt.branchOut(b['i32.ge_u'](i, rt.loadInt32Field(el, fieldOffset('FixedArrayBase', 'length'))), missed);
  return rt.element(el, objects(), i, 8);
}

export function lowerKeyedLoad(rt: Rt, o: V, key: V, int32: boolean, miss: () => V): V {
  const T = rt.module.tagged;
  const done = rt.label('element', [T]);
  const missed = rt.label('element_miss');
  rt.markCold(missed);
  const at = elementAccess(rt, o, key, int32, missed);
  const v = rt.load(at, T);
  rt.branchOut(rt.compareTagged('eq', v, rt.root('the_hole')), missed);
  rt.goto(done, v);
  rt.bind(missed);
  rt.goto(done, miss());
  return rt.bind(done)[0];
}

export function lowerKeyedStore(rt: Rt, o: V, key: V, value: V, int32: boolean, miss: () => void): void {
  const T = rt.module.tagged;
  const done = rt.label('element_stored');
  const missed = rt.label('element_store_miss');
  rt.markCold(missed);
  const at = elementAccess(rt, o, key, int32, missed);
  // a hole is an addition (which consults the prototypes: elements.rtq SetElement)
  rt.branchOut(rt.compareTagged('eq', rt.load(at, T), rt.root('the_hole')), missed);
  rt.store(at, T, value);
  writeBarrier(rt, at);
  rt.goto(done);
  rt.bind(missed);
  miss();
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
  rt.branchOut(rt.compareTagged('ne', callee, rt.taggedConst(c.charCodeAt)), missed);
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
