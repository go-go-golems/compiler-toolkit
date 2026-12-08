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

import type { RuntimeModule } from './lib.ts';

export function defineNumberAdd(m: RuntimeModule): void {
  const T = m.tagged;
  m.define('NumberAdd', [T, T], [T], (rt, a, b) => {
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
