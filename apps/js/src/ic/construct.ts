import { fieldOffset } from '../rtq/classes.ts';
import { tagged } from '../rtq/gc.ts';
import type { Rt } from '../rtq/lib.ts';
import type { B, IcContext, V } from './context.ts';
import { entry, epochNow, range } from './context.ts';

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

/** the new object of `new F` for a closure F of a function of the program (CTK-JS-017 D6, whole/build.ts): allocated inline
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
