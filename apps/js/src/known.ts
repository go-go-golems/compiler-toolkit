// known.ts — calls of known built-ins made directly (CTK-JS-015 design-doc/01 §5).
//
// A call whose callee is loaded by one of the keys below (a method of its receiver, `s.indexOf(t)`, or a global,
// `String(x)`) compares the callee with the built-in's JSFunction, an image constant. Equal, it calls the built-in's
// work with its arguments as values (`…Direct`, runtime: no argument area, no CallFunction), or for Math.sqrt computes
// f64.sqrt of the unboxed argument; otherwise it is the call. The compare is the guard: no profile is needed, and a
// profile that saw other targets only leaves the call as it is. CTK-JS-007's `charCodeAt` (inline, ic/strings.ts) is the
// first of these and stays its own op.

/** a built-in compiled code may call directly */
export interface KnownBuiltin {
  /** the property key (a method: loaded from the receiver) or the global name the callee is loaded by */
  key: string;
  global: boolean;
  /** the JS function's builtin (src/builtins.ts), whose JSFunction the callee is compared with */
  fn: string;
  /** its name in a profile's call targets */
  name: string;
  /** the runtime builtin doing the work, called with the receiver (`receiver`: a String.prototype method's) and
   * `arity` arguments, undefined for a missing one; `f64.sqrt` is computed inline */
  work: string;
  receiver: boolean;
  arity: number;
  /** the fewest and most arguments a call may pass (a missing one is not always undefined: `String()` is "") */
  min: number;
  max: number;
}

const method = (key: string, fn: string, name: string, arity: number, min = 0, max = Infinity): KnownBuiltin => ({ key, global: false, fn, name, work: `${fn}Direct`, receiver: true, arity, min, max });

export const KNOWN: readonly KnownBuiltin[] = [
  { key: 'sqrt', global: false, fn: 'MathSqrt', name: 'Math.sqrt', work: 'f64.sqrt', receiver: false, arity: 1, min: 1, max: 1 },
  { key: 'fromCharCode', global: false, fn: 'StringFromCharCodeJS', name: 'String.fromCharCode', work: 'StringFromCharCodeDirect', receiver: false, arity: 1, min: 1, max: 1 },
  { key: 'String', global: true, fn: 'StringConstructor', name: 'String', work: 'StringConstructorDirect', receiver: false, arity: 1, min: 1, max: Infinity },
  { key: 'Number', global: true, fn: 'NumberConstructor', name: 'Number', work: 'NumberConstructorDirect', receiver: false, arity: 1, min: 1, max: Infinity },
  { key: 'parseInt', global: true, fn: 'GlobalParseInt', name: 'parseInt', work: 'GlobalParseIntDirect', receiver: false, arity: 2, min: 0, max: Infinity },
  method('indexOf', 'StringPrototypeIndexOf', 'String.prototype.indexOf', 2),
  method('lastIndexOf', 'StringPrototypeLastIndexOf', 'String.prototype.lastIndexOf', 2),
  method('includes', 'StringPrototypeIncludes', 'String.prototype.includes', 2),
  method('startsWith', 'StringPrototypeStartsWith', 'String.prototype.startsWith', 2),
  method('slice', 'StringPrototypeSlice', 'String.prototype.slice', 2),
  method('charAt', 'StringPrototypeCharAt', 'String.prototype.charAt', 1),
];

export const KNOWN_BY_WORK = new Map(KNOWN.map(k => [k.work, k]));

/** the known built-in a call may be: its callee loaded by a known key (from the call's receiver, for a method), the
 * argument count in range. `callee`/`receiver` are the call's first two arguments (ign values) */
export function knownBuiltinOf(callee: { kind: string; attrs: Record<string, unknown>; args: unknown[] }, receiver: unknown, argc: number): KnownBuiltin | undefined {
  const k = KNOWN.find(e =>
    e.global ? callee.kind === 'global_get' && callee.attrs.key === e.key : callee.kind === 'get_named' && callee.attrs.key === e.key && callee.args[0] === receiver);
  return k && argc >= k.min && argc <= k.max ? k : undefined;
}
