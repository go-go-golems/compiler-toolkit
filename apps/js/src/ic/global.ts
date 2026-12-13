import { fieldOffset } from '../rtq/classes.ts';
import type { Rt } from '../rtq/lib.ts';
import type { B, IcContext, V } from './context.ts';
import { entry, epochNow, fieldAddress } from './context.ts';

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
