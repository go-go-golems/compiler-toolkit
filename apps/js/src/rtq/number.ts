// number.ts — NumberAdd, written by hand against the library layer, as the rtq compiler is to emit it for this source
// (the syntax is the design's proposal, docs §3):
//
//   class HeapNumber extends HeapObject { value: float64; }
//   type Number = Smi | HeapNumber;
//   extern macro TrySmiAdd(Smi, Smi): Smi labels Overflow;
//   extern macro SmiToFloat64(Smi): float64;
//   extern macro AllocateHeapNumber(float64): HeapNumber;
//
//   builtin NumberAdd(a: Number, b: Number): Number {
//     try {
//       typeswitch (a) {
//         case (a: Smi): {
//           typeswitch (b) {
//             case (b: Smi): return TrySmiAdd(a, b) otherwise goto Float64s(SmiToFloat64(a), SmiToFloat64(b));
//             case (b: HeapNumber): goto Float64s(SmiToFloat64(a), b.value);
//           }
//         }
//         case (a: HeapNumber): {
//           typeswitch (b) {
//             case (b: Smi): goto Float64s(a.value, SmiToFloat64(b));
//             case (b: HeapNumber): goto Float64s(a.value, b.value);
//           }
//         }
//       }
//     } label Float64s(x: float64, y: float64) {
//       return AllocateHeapNumber(x + y);
//     }
//   }
//
// The lowering rules this follows: a label is a block whose parameters are the label's; `goto L(args)` is a jump with
// arguments; `X otherwise goto L(…)` passes a fresh label to the extern macro X, whose block jumps to L; a typeswitch
// over Smi | HeapNumber is one isSmi test, and its last case needs no test because the type checker has narrowed `a`
// to HeapNumber by then; `b.value` is a load at the field's offset.

import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import type { Label } from '@go-go-golems/ctk-mid';
import type { Rt } from './lib.ts';
import type { RuntimeModule } from './module.ts';

type V = AnyValue;

export function defineNumberAdd(m: RuntimeModule): void {
  const T = m.tagged;
  m.builtin('NumberAdd', [T, T], [T], (rt, a, b) => {
    const float64s = rt.label('Float64s', ['f64', 'f64']);

    // typeswitch (a)
    const aSmi = rt.label('a_Smi');
    const aHeapNumber = rt.label('a_HeapNumber');
    rt.branch(rt.isSmi(a), aSmi, aHeapNumber);

    rt.bind(aSmi);
    {
      // typeswitch (b)
      const bSmi = rt.label('b_Smi');
      const bHeapNumber = rt.label('b_HeapNumber');
      rt.branch(rt.isSmi(b), bSmi, bHeapNumber);

      rt.bind(bSmi);
      const overflow = rt.label('Overflow');
      rt.ret(rt.trySmiAdd(a, b, overflow));
      rt.bind(overflow);
      rt.goto(float64s, rt.smiToFloat64(a), rt.smiToFloat64(b));

      rt.bind(bHeapNumber);
      rt.goto(float64s, rt.smiToFloat64(a), rt.heapNumberValue(b));
    }

    rt.bind(aHeapNumber);
    {
      const bSmi = rt.label('b_Smi');
      const bHeapNumber = rt.label('b_HeapNumber');
      rt.branch(rt.isSmi(b), bSmi, bHeapNumber);

      rt.bind(bSmi);
      rt.goto(float64s, rt.heapNumberValue(a), rt.smiToFloat64(b));

      rt.bind(bHeapNumber);
      rt.goto(float64s, rt.heapNumberValue(a), rt.heapNumberValue(b));
    }

    const [x, y] = rt.bind(float64s);
    rt.ret(rt.allocateHeapNumber(rt.b['f64.add'](x, y)));
  });
}

/**
 * A binary Number builtin in NumberAdd's shape: a typeswitch on each operand; two Smis go to `smi`, which returns a
 * result or leaves for the label `toFloat64s()` gives, which converts both Smis to doubles; every other combination
 * goes to Float64s with both values as doubles, where `float` makes the result. (number.rtq states NumberAdd itself;
 * the rest of the Number runtime moves to rtq in phase 4.)
 */
function defineNumberBinary(m: RuntimeModule, name: string, smi: (rt: Rt, a: V, b: V, toFloat64s: () => Label) => V, float: (rt: Rt, x: V, y: V) => V): void {
  const T = m.tagged;
  m.builtin(name, [T, T], [T], (rt, a, b) => {
    const float64s = rt.label('Float64s', ['f64', 'f64']);
    let smisToFloat64s: Label | null = null;
    const aSmi = rt.label('a_Smi');
    const aHeapNumber = rt.label('a_HeapNumber');
    rt.branch(rt.isSmi(a), aSmi, aHeapNumber);
    rt.bind(aSmi);
    {
      const bSmi = rt.label('b_Smi');
      const bHeapNumber = rt.label('b_HeapNumber');
      rt.branch(rt.isSmi(b), bSmi, bHeapNumber);
      rt.bind(bSmi);
      rt.ret(smi(rt, a, b, () => (smisToFloat64s ??= rt.label('Smis_to_Float64s'))));
      if (smisToFloat64s) {
        rt.bind(smisToFloat64s);
        rt.goto(float64s, rt.smiToFloat64(a), rt.smiToFloat64(b));
      }
      rt.bind(bHeapNumber);
      rt.goto(float64s, rt.smiToFloat64(a), rt.heapNumberValue(b));
    }
    rt.bind(aHeapNumber);
    {
      const bSmi = rt.label('b_Smi');
      const bHeapNumber = rt.label('b_HeapNumber');
      rt.branch(rt.isSmi(b), bSmi, bHeapNumber);
      rt.bind(bSmi);
      rt.goto(float64s, rt.heapNumberValue(a), rt.smiToFloat64(b));
      rt.bind(bHeapNumber);
      rt.goto(float64s, rt.heapNumberValue(a), rt.heapNumberValue(b));
    }
    const [x, y] = rt.bind(float64s);
    rt.ret(float(rt, x, y));
  });
}

/** the arithmetic of phase 1: -, *, / on Numbers; a Smi result where V8 gives one, a new HeapNumber otherwise */
export function defineNumberArithmetic(m: RuntimeModule): void {
  defineNumberBinary(m, 'NumberSubtract', (rt, a, b, out) => rt.trySmiSub(a, b, out()), (rt, x, y) => rt.allocateHeapNumber(rt.b['f64.sub'](x, y)));
  defineNumberBinary(m, 'NumberMultiply', (rt, a, b, out) => rt.trySmiMul(a, b, out()), (rt, x, y) => rt.allocateHeapNumber(rt.b['f64.mul'](x, y)));
  defineNumberBinary(m, 'NumberDivide', (rt, a, b, out) => rt.smiDiv(a, b, { zero: out(), minusZero: out(), notSmi: out() }), (rt, x, y) => rt.allocateHeapNumber(rt.b['f64.div'](x, y)));
  // the remainder of two Smis (the remainder of doubles needs fmod, which belongs to phase 4's Number runtime): NaN for
  // a zero divisor, -0 for a zero remainder of a negative dividend, a Smi otherwise
  const T = m.tagged;
  m.builtin('SmiModulus', [T, T], [T], (rt, a, b) => {
    const zero = rt.label('DivisionByZero');
    const minusZero = rt.label('MinusZero');
    rt.ret(rt.smiMod(a, b, { zero, minusZero }));
    rt.bind(zero);
    rt.ret(rt.allocateHeapNumber(rt.float64(NaN)));
    rt.bind(minusZero);
    rt.ret(rt.allocateHeapNumber(rt.float64(-0)));
  });
}

/** the comparisons of phase 1: <, <=, >, >=, == on Numbers, giving the Oddballs true and false. Two Smis compare as
 * tagged values; anything else as doubles, where NaN compares false and -0 equals 0. */
export function defineNumberComparisons(m: RuntimeModule): void {
  const ops = [
    ['NumberLessThan', 'lt_s', 'f64.lt'],
    ['NumberLessThanOrEqual', 'le_s', 'f64.le'],
    ['NumberGreaterThan', 'gt_s', 'f64.gt'],
    ['NumberGreaterThanOrEqual', 'ge_s', 'f64.ge'],
    ['NumberEqual', 'eq', 'f64.eq'],
  ] as const;
  for (const [name, smiOp, f64Op] of ops)
    defineNumberBinary(m, name, (rt, a, b) => rt.booleanFrom(rt.compareTagged(smiOp, a, b)), (rt, x, y) => rt.booleanFrom(rt.b[f64Op](x, y)));
}

/** conversions between Numbers and machine values: ToInt32 of a Number, a double as a Number */
export function defineNumberConversions(m: RuntimeModule): void {
  const T = m.tagged;
  m.builtin('NumberToInt32', [T], ['i32'], (rt, a) => rt.ret(rt.numberToInt32(a)));
  m.builtin('Float64ToNumber', ['f64'], [T], (rt, x) => rt.ret(rt.float64ToNumber(x)));
}

/** InitHeap: writes the objects at fixed addresses, before anything else runs */
export function defineInitHeap(m: RuntimeModule): void {
  m.builtin('InitHeap', [], [], rt => {
    rt.initHeap();
    rt.ret();
  });
}
