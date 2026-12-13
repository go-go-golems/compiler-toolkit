import { fieldOffset } from '../rtq/classes.ts';
import { tagged, writeBarrier } from '../rtq/gc.ts';
import { HEAP_NUMBER_MAP } from '../rtq/representation.ts';
import type { Rt } from '../rtq/lib.ts';
import type { B, StoredValue, V } from './context.ts';
import { objects, range, smiOf } from './context.ts';

/** a narrowed keyed load's result (CTK-JS-015 design-doc/01 §3.4): the f64 of a double element, and the tagged value
 * of every other path, which the caller untags (with its bailout) in the block it is given, then joins `f64` */
export interface Float64Load {
  tagged: V;
  f64: ReturnType<Rt['label']>;
}

/** V8's hole NaN (runtime/elements.rtq HoleNanBits), and the canonical NaN a double element holds instead of any other */
const holeNaNBits = () => BigInt.asIntN(64, 0xfff7fffffff7ffffn);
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

/** o[key]: an element of fast elements that is not a hole, as a value (a double element as a Number: a Smi when it is
 * one, else a new HeapNumber) or, for a narrowed load fused with its guard (`float64`), a double element's f64 and every
 * other path's tagged value (as lowerNamedLoad's Float64Load); anything else `miss`. A double element is never a miss
 * (CTK-JS-021: in the speculative region a miss is a bailout, and a training run's values do not say which kind an
 * array's elements have when it is timed): `double` says how it is read.
 *   inline   its value, boxed unless it is a Smi or the load is fused (a site that saw doubles, or whose miss returns)
 *   smi      a Smi when it is one, else `miss`: a load read only as an int32, whose guard would bail out on the others
 *   (a call) a cold runtime call, at the other sites that bail out on a miss and whose profile saw no double
 * A path that calls or allocates and returns into the loop costs the loops over integer arrays too, where it never runs
 * (crypto: 20 % more instructions, CTK-JS-021 design-doc/01 §7.3); `smi` does neither. */
export type DoubleElement = 'inline' | 'smi' | (() => V);
export function lowerKeyedLoad(rt: Rt, o: V, key: V, int32: boolean, miss: () => V, double: DoubleElement): V;
export function lowerKeyedLoad(rt: Rt, o: V, key: V, int32: boolean, miss: () => V, double: 'inline', float64: true): Float64Load;
export function lowerKeyedLoad(rt: Rt, o: V, key: V, int32: boolean, miss: () => V, double: DoubleElement, float64 = false): V | Float64Load {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('element', [T]);
  const doneF64 = float64 ? rt.label('element_f64', ['f64']) : null;
  const missed = rt.label('element_miss');
  rt.markCold(missed);
  const { el, i, kind } = elementsOf(rt, o, key, int32, missed);
  const doubleKinds = rt.label('double_elements');
  rt.branchOut(b['i32.ge_u'](kind, rt.int32(4)), doubleKinds);
  const v = rt.load(rt.element(el, objects(), i, 8), T);
  rt.branchOut(rt.compareTagged('eq', v, rt.root('the_hole')), missed);
  rt.goto(done, v);
  if (double !== 'inline') {
    rt.markCold(doubleKinds);
    rt.bind(doubleKinds);
    rt.goto(done, double === 'smi' ? smiOf(rt, rt.load(doubleElement(rt, el, i), 'f64'), missed) : double());
    rt.bind(missed);
    rt.goto(done, miss());
    return rt.bind(done)[0];
  }
  rt.bind(doubleKinds);
  const bits = rt.load(doubleElement(rt, el, i), 'i64');
  rt.branchOut(b['i64.eq'](bits, b['i64.const'](holeNaNBits())), missed);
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
 * tagged (the runtime makes the kind more general). Every fast kind inline, whatever the profile saw (CTK-JS-021): a
 * number stored into a double array allocates nothing */
export function lowerKeyedStore(rt: Rt, o: V, key: V, value: StoredValue, int32: boolean, miss: (value: V) => void): void {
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
  // the double kinds take numbers: anything else misses
  const inline = other === null;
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
    rt.branchOut(b['i64.eq'](rt.load(at, 'i64'), b['i64.const'](holeNaNBits())), missed);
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
