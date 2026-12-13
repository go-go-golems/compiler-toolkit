import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import type { Rt } from '../rtq/lib.ts';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

/** the unboxed tjs ops that are one mid op */
export const F64_MID: Record<string, string> = {
  float64_add: 'f64.add',
  float64_sub: 'f64.sub',
  float64_mul: 'f64.mul',
  float64_div: 'f64.div',
  float64_neg: 'f64.neg',
  float64_eq: 'f64.eq',
  float64_lt: 'f64.lt',
  float64_le: 'f64.le',
  float64_gt: 'f64.gt',
  float64_ge: 'f64.ge',
  int32_to_float64: 'f64.convert_i32_s',
  uint32_to_float64: 'f64.convert_i32_u',
};

/** ToInt32 of a double: in (-2^31 - 1, 2^31) the truncation (NaN fails the test and takes the slow path, which gives 0);
 * elsewhere Rt.float64ToInt32's exact modulo, cold */
export function float64ToInt32(rt: Rt, x: V): V {
  const b = rt.b as B;
  const done = rt.label('int32', ['i32']);
  const slow = rt.label('to_int32');
  rt.markCold(slow);
  rt.branchOut(b['i32.eqz'](b['f64.lt'](b['f64.abs'](x), rt.float64(2 ** 31))), slow);
  rt.goto(done, b['i32.trunc_sat_f64_s'](x));
  rt.bind(slow);
  rt.goto(done, rt.float64ToInt32(x));
  return rt.bind(done)[0];
}

/** JavaScript's % on doubles: two positive int32s inline (their remainder is positive, so never -0), anything else
 * Float64Mod (generic.rtq: musl's fmod), cold */
export function float64Mod(rt: Rt, x: V, y: V): V {
  const b = rt.b as B;
  const done = rt.label('mod', ['f64']);
  const slow = rt.label('fmod');
  rt.markCold(slow);
  const xi = b['i32.trunc_sat_f64_s'](x);
  const yi = b['i32.trunc_sat_f64_s'](y);
  const exact = b['i32.and'](b['f64.eq'](b['f64.convert_i32_s'](xi), x), b['f64.eq'](b['f64.convert_i32_s'](yi), y));
  const positive = b['i32.and'](b['i32.gt_s'](xi, rt.int32(0)), b['i32.gt_s'](yi, rt.int32(0)));
  rt.branchOut(b['i32.eqz'](b['i32.and'](exact, positive)), slow);
  rt.goto(done, b['f64.convert_i32_s'](b['i32.rem_u'](xi, yi)));
  rt.bind(slow);
  rt.goto(done, rt.call('Float64Mod', x, y));
  return rt.bind(done)[0];
}

/** the double of a tagged value the types prove a Number: a Smi's value, or a HeapNumber's (its address derived and
 * loaded at once) */
export function numberToFloat64(rt: Rt, x: V): V {
  const done = rt.label('f64', ['f64']);
  const smi = rt.label('smi');
  const heap = rt.label('heap_number');
  rt.branch(rt.isSmi(x), smi, heap);
  rt.bind(smi);
  rt.goto(done, rt.smiToFloat64(x));
  rt.bind(heap);
  rt.goto(done, rt.heapNumberValue(x));
  return rt.bind(done)[0];
}
