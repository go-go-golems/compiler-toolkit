// boundary.ts — the boundary between the interpreter (host values) and compiled code (tagged values on the module's own
// heap), CTK-JS-002 design-doc/02 §4.5 and §4.7. Only machine values cross it: each value is a pair (kind, double), as rtq's
// probes take them, so that the same call works on mid's interpreter, on WebAssembly and through the native host's line
// protocol, and no engine has to read or write our heap from outside.
//
//   kind   0 a Smi, 1 a HeapNumber (both: the double is the number), 2 undefined, 3 null, 4 true, 5 false
//
// A function's boundary entry `f#entry(k0, x0, k1, x1, …) → (kind, double)` takes one pair per declared parameter, makes
// each tagged value (a number becomes a Smi or a HeapNumber as Float64ToNumber decides), calls the function's direct
// entry with no closure and an undefined receiver, and describes the result. It first empties the allocation space: no
// heap value outlives a boundary call in CTK-JS-002 (arguments and results cross as machine values, and compiled code has
// nowhere else to keep one), so this is all the memory management compiled code needs until it compiles whole programs.

import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import type { MidType } from '@go-go-golems/ctk-mid';
import { HEAP_NUMBER_MAP, ODDBALL_MAP, OddballKind, fieldsOf } from './rtq/representation.ts';
import type { OddballName } from './rtq/representation.ts';
import { ABORT, GLOBAL } from './rtq/globals.ts';
import type { Rt } from './rtq/lib.ts';
import type { RuntimeModule } from './rtq/module.ts';
import { resetHeap, tagged } from './rtq/gc.ts';

type V = AnyValue;

/** what a value crossing the boundary is */
export const KIND = { smi: 0, heapNumber: 1, undefined: 2, null: 3, true: 4, false: 5 } as const;

/** a value of the number world as it crosses: [kind, double]; null for any other value (a string, an object, …) */
export function toBoundary(x: unknown): [number, number] | null {
  if (typeof x === 'number') return [KIND.smi, x];
  if (x === undefined) return [KIND.undefined, 0];
  if (x === null) return [KIND.null, 0];
  if (x === true) return [KIND.true, 0];
  if (x === false) return [KIND.false, 0];
  return null;
}

/** the host value of a value that crossed */
export function fromBoundary(kind: number, x: number): unknown {
  switch (kind) {
    case KIND.smi:
    case KIND.heapNumber:
      return x;
    case KIND.undefined:
      return undefined;
    case KIND.null:
      return null;
    case KIND.true:
      return true;
    case KIND.false:
      return false;
  }
  throw new Error(`a value of kind ${kind} crossed the boundary`);
}

/** the tagged value of a (kind, double) pair */
function fromPair(rt: Rt, kind: V, x: V): V {
  const b = rt.b as Record<string, (...a: unknown[]) => V>;
  const done = rt.label('value', [rt.module.tagged]);
  const number = rt.label('number');
  const oddball = rt.label('oddball');
  rt.branch(b['i32.lt_u'](kind, rt.int32(KIND.undefined)), number, oddball);
  rt.bind(number);
  rt.goto(done, rt.float64ToNumber(x));
  rt.bind(oddball);
  for (const name of ['undefined', 'null', 'true'] as const) {
    const it = rt.label(name);
    const next = rt.label(`not_${name}`);
    rt.branch(b['i32.eq'](kind, rt.int32(KIND[name])), it, next);
    rt.bind(it);
    rt.goto(done, rt.oddball(name));
    rt.bind(next);
  }
  rt.goto(done, rt.oddball('false'));
  return rt.bind(done)[0];
}

/** return a tagged value as a (kind, double) pair; anything but a Number or an oddball aborts */
function returnPair(rt: Rt, t: V): void {
  const b = rt.b as Record<string, (...a: unknown[]) => V>;
  const f = fieldsOf(rt.tagging);
  const smi = rt.label('Smi');
  const heapObject = rt.label('HeapObject');
  rt.branch(rt.isSmi(t), smi, heapObject);
  rt.bind(smi);
  rt.ret(rt.int32(KIND.smi), rt.smiToFloat64(t));
  rt.bind(heapObject);
  const heapNumber = rt.label('HeapNumber');
  const notHeapNumber = rt.label('not_HeapNumber');
  rt.branch(rt.hasMap(t, HEAP_NUMBER_MAP), heapNumber, notHeapNumber);
  rt.bind(heapNumber);
  rt.ret(rt.int32(KIND.heapNumber), rt.heapNumberValue(t));
  rt.bind(notHeapNumber);
  const oddball = rt.label('Oddball');
  const other = rt.label('other');
  rt.branch(rt.hasMap(t, ODDBALL_MAP), oddball, other);
  rt.bind(oddball);
  // an Oddball's kind field: OddballKind, in KIND's order from undefined on
  rt.ret(b['i32.add'](rt.loadInt32Field(t, f.oddballKind), rt.int32(KIND.undefined - OddballKind.undefined)), rt.float64(0));
  rt.bind(other);
  rt.abort(ABORT.boundaryValue);
}

/** the name of the function that gives back the root stack's words a trapped call left reserved (CTK-JS-005): the tier
 * calls it after a trap. Not in a boundary entry: its own reservation comes first. */
export const RESET_ROOTS = '#reset-roots';
export function defineResetRoots(m: RuntimeModule): void {
  m.builtin(RESET_ROOTS, [], [], rt => {
    (rt.b as Record<string, (...a: unknown[]) => V>)['global.set'](rt.int32(m.memory.rootStack?.base ?? 0), { global: GLOBAL.root_sp });
    rt.ret();
  });
}

/** define `entry`, the boundary entry of the function whose direct entry is `direct`, with `arity` declared parameters */
export function defineEntry(m: RuntimeModule, entry: string, direct: string, arity: number): void {
  const params: MidType[] = Array.from({ length: arity }, () => ['i32', 'f64'] as MidType[]).flat();
  m.builtin(entry, params, ['i32', 'f64'], (rt, ...ps) => {
    const b = rt.b as Record<string, (...a: unknown[]) => V>;
    resetHeap(rt);
    b['global.set'](rt.int32(0), { global: GLOBAL.abort });
    // each argument is a root while the next one is made (a HeapNumber allocates)
    const args = Array.from({ length: arity }, (_, i) => tagged(fromPair(rt, ps[2 * i], ps[2 * i + 1])));
    const undef = rt.oddball('undefined' satisfies OddballName);
    returnPair(rt, rt.call(direct, undef, undef, ...args));
  });
}
