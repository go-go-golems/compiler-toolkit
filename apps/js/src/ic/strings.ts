import { fieldOffset } from '../rtq/classes.ts';
import { root } from '../rtq/representation.ts';
import type { Rt } from '../rtq/lib.ts';
import type { B, IcContext, V } from './context.ts';
import { range } from './context.ts';

/** s.charCodeAt(i) when the callee is the built-in, s a flat string (sequential, or a cons string already flattened:
 * its second part empty) and i an index in it: the code unit as a Smi; anything else `slow`, the call */
// `builtin`: when given, the path of the built-in on a string and an integer index that the inline code does not read
// (an index out of bounds, a cons string to flatten), which runs no JavaScript; `slow` the rest (another callee or
// receiver, an index that is not an integer)
export function lowerCharCodeAt(rt: Rt, c: IcContext, callee: V, s: V, index: V, int32: boolean, slow: () => V, builtin?: () => V): V {
  const b = rt.b as unknown as B;
  const T = rt.module.tagged;
  const done = rt.label('char_code', [T]);
  const missed = rt.label('char_code_call');
  rt.markCold(missed);
  const unread = builtin ? rt.label('char_code_builtin') : missed;
  if (builtin) rt.markCold(unread);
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
  rt.branchOut(b['i32.ge_u'](i, rt.loadInt32Field(s, fieldOffset('String', 'length'))), unread);
  // a flattened cons string: its first part
  const flat = rt.label('flat', [T]);
  const cons = rt.label('cons');
  const one = range('ConsOneByteString')[0];
  const two = range('ConsTwoByteString')[0];
  rt.branchOut(b['i32.or'](b['i32.eq'](type, rt.int32(one)), b['i32.eq'](type, rt.int32(two))), cons);
  rt.goto(flat, s);
  rt.bind(cons);
  rt.branchOut(b['i32.ne'](rt.loadInt32Field(rt.loadTaggedField(s, fieldOffset('ConsOneByteString', 'second')), fieldOffset('String', 'length')), rt.int32(0)), unread);
  rt.goto(flat, rt.loadTaggedField(s, fieldOffset('ConsOneByteString', 'first')));
  const [f] = rt.bind(flat);
  const t = typeOf(f);
  const twoByte = rt.label('two_byte');
  const [o0, o1] = range('SeqOneByteString');
  const [t0, t1] = range('SeqTwoByteString');
  rt.branchOut(rt.inRange(t, t0, t1), twoByte);
  rt.branchOut(b['i32.eqz'](rt.inRange(t, o0, o1)), unread);
  rt.goto(done, rt.smiTag(rt.load(rt.element(f, fieldOffset('SeqOneByteString', 'chars'), i, 1), 'u8')));
  rt.bind(twoByte);
  rt.goto(done, rt.smiTag(rt.load(rt.element(f, fieldOffset('SeqTwoByteString', 'chars'), i, 2), 'u16')));
  if (builtin) {
    rt.bind(unread);
    rt.goto(done, builtin());
  }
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
