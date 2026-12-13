import { fieldOffset } from '../rtq/classes.ts';
import { tagged, writeBarrier } from '../rtq/gc.ts';
import { HEAP_NUMBER_MAP } from '../rtq/representation.ts';
import type { Rt } from '../rtq/lib.ts';
import type { B, IcContext, StoredValue, V } from './context.ts';
import { H, IC_KINDS, entry, epochNow, fieldAddress, range, smiOf } from './context.ts';

/** receiver.key: the length tests, then the entries; `miss` builds the call of the miss handler (and its throw test).
 * A Double field's box is never handed out (CTK-JS-015 design-doc/01 §3.2): a load takes a Smi inline and leaves a box to
 * the miss handler, which copies it. (A Double field read as a double is R1's load_field, CTK-JS-018: the fused narrowed
 * form of this load is gone.) */
export function lowerNamedLoad(rt: Rt, c: IcContext, o: V, at: number, attrs: { entries: number; inline: number; kinds: number; length: string }, miss: () => V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('loaded', [T]);
  const finish = (): V => rt.bind(done)[0];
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
      // the word, in the object or in its properties store (one path: a select of the base); a Double field's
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
    if (k & (IC_KINDS.holder | IC_KINDS.constant)) {
      const own = rt.label('own_field');
      rt.branchOut(b['i32.eqz'](bit(H.holder | H.constant)), own);
      rt.branchOut(rt.compareTagged('ne', epochNow(rt, c), entry(rt, c, e, 3)), missed);
      if (k & IC_KINDS.constant) {
        const constant = rt.label('constant');
        rt.branchOut(bit(H.constant), constant);
        const holder = rt.label('holder');
        rt.goto(holder);
        rt.bind(constant);
        rt.goto(done, entry(rt, c, e, 2));
        rt.bind(holder);
      }
      if (k & IC_KINDS.holder) {
        const holder = entry(rt, c, e, 2);
        // a dictionary-mode receiver's entry is this very object's
        rt.branchOut(b['i32.and'](b['i32.ne'](bit(H.receiverIsHolder), rt.int32(0)), rt.compareTagged('ne', o, holder)), missed);
        field(holder);
      } else rt.goto(missed);
      rt.bind(own);
    }
    // the entry may be a holder's or a constant (the miss handler makes every kind): those miss when not inline
    else rt.branchOut(bit(H.holder | H.constant), missed);
    if (k & IC_KINDS.ownField) field(o);
    else rt.goto(missed);
    rt.bind(next);
  }
  rt.goto(missed);
  rt.bind(missed);
  rt.goto(done, miss());
  return finish();
}

/** receiver.key = value (or its definition): the entries, own fields and additions in-object (CTK-JS-015 design-doc/01
 * §3.4). A Double field takes a Smi over a Smi inline; a site of the `double` kind (a profile saw HeapNumbers stored,
 * or the value is a narrowed double) also writes a number into the field's box and allocates a new field's own box;
 * anything else is the miss handler's. `miss` takes the value tagged. Few blocks per site: every block of a large
 * function carries its live values (React's module function, diary). */
export function lowerNamedStore(rt: Rt, c: IcContext, o: V, value0: StoredValue, at: number, attrs: { entries: number; inline: number; kinds: number; define: number }, miss: (value: V) => void): void {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  // a double at a site that saw no HeapNumber stored: boxed once, here (one allocation, not one per path)
  const value: StoredValue = 'f64' in value0 && !(attrs.kinds & IC_KINDS.double) ? { tagged: rt.float64ToNumber(value0.f64) } : value0;
  const done = rt.label('stored');
  const missed = rt.label('store_miss');
  rt.markCold(missed);
  const f64 = 'f64' in value ? value.f64 : null;
  const smi = 'smi' in value ? value.smi : null;
  const other = 'other' in value ? value.other : null;
  const tagged = 'tagged' in value ? value.tagged : (smi ?? other);
  /** the value tagged: a double boxed where it is needed (an allocation: o is a root across it) */
  const taggedValue = (): V => (f64 === null ? tagged! : rt.float64ToNumber(f64));
  const doubles = (attrs.kinds & IC_KINDS.double) !== 0;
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
    const add = k & IC_KINDS.transition ? rt.label('add') : null;
    if (add) rt.branchOut(b['i32.ne'](b['i32.and'](h, rt.int32(H.transition)), rt.int32(0)), add);
    if (k & IC_KINDS.ownField) {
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
