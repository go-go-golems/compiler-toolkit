import { fieldOffset } from '../rtq/classes.ts';
import { tagged, writeBarrier } from '../rtq/gc.ts';
import { HEAP_NUMBER_MAP } from '../rtq/representation.ts';
import type { Rt } from '../rtq/lib.ts';
import type { B, IcContext, StoredValue, V } from './context.ts';
import { epochNow, objects, smiOf } from './context.ts';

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
