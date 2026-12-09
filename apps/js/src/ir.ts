// ir.ts — ign: V8's bytecode as an SSA IR on blocks with parameters (tk.frag.edges). One op per operation a bytecode
// performs on JavaScript values; the registers and the accumulator of the bytecode are gone (translate.ts turns them
// into SSA values), and so are the bytecodes that only move values between them (Ldar, Star, Mov).
//
// Every op has an eval over the values of the process that runs it ("host values"): `add` adds two JavaScript values
// with the host's `+`, `get_named` reads a property of a host object. What an op needs beyond its arguments it asks of
// the context, an `IgnRuntime` (runtime.ts): the global object, how to make a closure, how to call. So `module.run`
// interprets a program with the host's values, objects, collector and library, and is the reference every later
// stage is checked against.
//
// A function of the IR has the parameters (closure, this, a0, a1, …): the function object being run (V8's <closure>
// register), the receiver, and the declared parameters. A function whose bytecode reads the call's actual arguments
// (a rest parameter, the `arguments` object) has one more, last: `argv`, the arguments as the caller passed them, and
// `fn.meta.argv` is set (declaredParams says which parameters are the declared ones).
//
// Each op that V8 gives a feedback slot keeps its number in `slot`. Nothing reads it yet; the optimizing tier will
// find the recorded types by it.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { IgnRuntime } from './runtime.ts';

/** the value of a variable in its temporal dead zone (V8's "the hole"): never a value a program can see */
export const HOLE: unique symbol = Symbol('the_hole') as never;

const ODDBALLS: Record<string, unknown> = { undefined: undefined, null: null, true: true, false: false, hole: HOLE };

type Rt = IgnRuntime;
const toNumeric = (x: any): any => (typeof x === 'bigint' ? x : +x);

/** the binary operators: V8's Add, Sub, … and their -Smi forms (whose right operand is a `smi` constant here) */
export const BINARY: Record<string, (a: any, b: any) => unknown> = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  mod: (a, b) => a % b,
  exp: (a, b) => a ** b,
  bitor: (a, b) => a | b,
  bitxor: (a, b) => a ^ b,
  bitand: (a, b) => a & b,
  shl: (a, b) => a << b,
  sar: (a, b) => a >> b,
  shr: (a, b) => a >>> b,
};

/** the comparisons: a boolean each */
export const COMPARE: Record<string, (a: any, b: any) => boolean> = {
  eq: (a, b) => a == b,
  strict_eq: (a, b) => a === b,
  lt: (a, b) => a < b,
  gt: (a, b) => a > b,
  le: (a, b) => a <= b,
  ge: (a, b) => a >= b,
};

const UNARY: Record<string, (a: any) => unknown> = {
  inc: a => (typeof a === 'bigint' ? a + 1n : +a + 1),
  dec: a => (typeof a === 'bigint' ? a - 1n : +a - 1),
  neg: a => -a,
  bitnot: a => ~a,
  to_numeric: toNumeric,
  to_number: a => +a,
};

/** JavaScript's ToPropertyKey: a symbol stays a symbol, anything else becomes a string (its toString, for an object) */
const toName = (a: unknown): unknown => (typeof a === 'symbol' ? a : String(a));
const isReceiver = (a: unknown): a is object => (typeof a === 'object' && a !== null) || typeof a === 'function';

/** a function's `name` from a property key, as SetFunctionName makes it: a symbol's description in brackets */
const functionName = (key: unknown): string => (typeof key === 'symbol' ? (key.description === undefined ? '' : `[${key.description}]`) : String(key));

/** define an own data property, writable, enumerable and configurable (CreateDataPropertyOrThrow) */
function defineOwn(o: unknown, key: unknown, value: unknown): void {
  if (!Reflect.defineProperty(o as object, toName(key) as PropertyKey, { value, writable: true, enumerable: true, configurable: true })) throw new TypeError(`Cannot define property ${String(key)}, object is not extensible`);
}

/** the regular expression flags of V8's JSRegExp::Flags, by bit (src/regexp/regexp-flags.h), in the order `flags` prints them */
const REGEXP_FLAGS: [number, string][] = [[7, 'd'], [0, 'g'], [1, 'i'], [6, 'l'], [2, 'm'], [5, 's'], [4, 'u'], [8, 'v'], [3, 'y']];
export const regexpFlags = (bits: number): string => REGEXP_FLAGS.filter(([bit]) => bits & (1 << bit)).map(([, c]) => c).join('');

/** V8's runtime functions a bytecode may call (CallRuntime) that this runtime implements: on host values, each throws the
 * error V8's does. The others are refused by name when a function is translated. */
export const RUNTIME_FUNCTIONS: Record<string, (args: unknown[]) => unknown> = {
  ThrowIteratorResultNotAnObject: ([r]) => {
    throw new TypeError(`Iterator result ${String(r)} is not an object`);
  },
  ThrowPatternAssignmentNonCoercible: ([v]) => {
    throw new TypeError(`Cannot destructure '${String(v)}' as it is ${v === null ? 'null' : 'undefined'}.`);
  },
};

/** the tests of one value that V8's JumpIf… and Test… bytecodes make */
const IS: Record<string, (a: unknown) => boolean> = {
  null: a => a === null,
  undefined: a => a === undefined,
  nullish: a => a === null || a === undefined,
  true: a => a === true,
  false: a => a === false,
  receiver: a => (typeof a === 'object' && a !== null) || typeof a === 'function',
};

const numeric = tk.fragment('ign-operators').define(ir => {
  for (const [name, f] of Object.entries(BINARY)) ir.op(name, { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([a, b]: unknown[]) => f(a, b) });
  for (const [name, f] of Object.entries(COMPARE)) ir.op(name, { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([a, b]: unknown[]) => f(a, b) });
  for (const [name, f] of Object.entries(UNARY)) ir.op(name, { args: 1, attrs: { slot: 'int' }, effect: 'call', eval: ([a]: unknown[]) => f(a) });
});

/** the ops of objects, conversions, iteration and the call's arguments: defined without static types (the translator
 * builds every op by name), so that the IR's type stays within what TypeScript instantiates */
const objects = tk.fragment('ign-objects').define(ir => {
  // ---- objects: literals, own properties, deletion, the tests `in` and `instanceof`
  ir.op('new_object', { attrs: { null_proto: 'bool?' }, effect: 'write', eval: (_, { null_proto }) => (null_proto ? Object.create(null) : {}) });
  ir.op('clone_object', { args: 1, attrs: { flags: 'int', slot: 'int' }, effect: 'call', eval: ([src]) => ({ ...(src as object) }) });
  ir.op('define_own', { args: 2, attrs: { key: 'str', slot: 'int' }, effect: 'call', result: false, eval: ([o, v], { key }) => defineOwn(o, key, v) });
  ir.op('define_own_keyed', {
    args: 3,
    attrs: { set_name: 'bool?', slot: 'int' },
    effect: 'call',
    result: false,
    eval: ([o, k, v], { set_name }) => {
      if (set_name && typeof v === 'function') Object.defineProperty(v, 'name', { value: functionName(k), configurable: true });
      defineOwn(o, k, v);
    },
  });
  ir.op('delete', {
    args: 2,
    attrs: { strict: 'bool' },
    effect: 'call',
    eval: ([o, k], { strict }) => {
      if (o === null || o === undefined) throw new TypeError('Cannot convert undefined or null to object');
      const done = Reflect.deleteProperty(Object(o), toName(k) as PropertyKey);
      if (!done && strict) throw new TypeError(`Cannot delete property '${String(k)}' of ${String(o)}`);
      return done;
    },
  });
  ir.op('has', {
    args: 2,
    attrs: { slot: 'int' },
    effect: 'call',
    eval: ([key, o]) => {
      if (!isReceiver(o)) throw new TypeError(`Cannot use 'in' operator to search for '${String(key)}' in ${String(o)}`);
      return (toName(key) as PropertyKey) in o;
    },
  });
  ir.op('instance_of', { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([o, c]) => o instanceof (c as new () => unknown) });
  ir.op('regexp', { attrs: { pattern: 'str', flags: 'str' }, effect: 'write', eval: (_, { pattern, flags }) => new RegExp(pattern, flags) });
  // ---- conversions
  ir.op('to_name', { args: 1, effect: 'call', eval: ([a]) => toName(a) });
  ir.op('to_object', {
    args: 1,
    effect: 'call',
    eval: ([a]) => {
      if (a === null || a === undefined) throw new TypeError('Cannot convert undefined or null to object');
      return Object(a);
    },
  });
  ir.op('to_string', {
    args: 1,
    effect: 'call',
    eval: ([a]) => {
      if (typeof a === 'symbol') throw new TypeError('Cannot convert a Symbol value to a string');
      return String(a);
    },
  });
  // ---- iteration: [...x], the iterator of x, and for-in (the keys of an object, then each one that is still there)
  ir.op('array_from', { args: 1, effect: 'call', eval: ([x]) => [...(x as Iterable<unknown>)] });
  ir.op('get_iterator', {
    args: 1,
    attrs: { slot: 'int' },
    effect: 'call',
    eval: ([x]) => {
      const it = (x as { [Symbol.iterator](): unknown })[Symbol.iterator]();
      if (!isReceiver(it)) throw new TypeError('Result of the Symbol.iterator method is not an object');
      return it;
    },
  });
  ir.op('for_in_keys', {
    args: 1,
    effect: 'read',
    eval: ([o]) => {
      const keys: string[] = [];
      for (const k in o as object) keys.push(k);
      return keys;
    },
  });
  ir.op('for_in_length', { args: 1, eval: ([keys]) => (keys as string[]).length });
  ir.op('for_in_continue', { args: 2, eval: ([i, n]) => (i as number) < (n as number) });
  ir.op('for_in_next', {
    args: 3,
    effect: 'read',
    eval: ([o, i, keys]) => {
      const k = (keys as string[])[i as number];
      return k in (o as object) ? k : undefined;
    },
  });
  ir.op('for_in_step', { args: 1, eval: ([i]) => (i as number) + 1 });
  // ---- the arguments of the call, from `argv`: a rest parameter's array, the `arguments` object of strict code
  ir.op('rest_args', { args: 1, attrs: { from: 'int' }, effect: 'write', eval: ([argv], { from }) => (argv as unknown[]).slice(from) });
  ir.op('arguments_object', { args: 1, effect: 'write', eval: ([argv]) => Reflect.apply(unmappedArguments, undefined, argv as unknown[]) });
  // ---- calls with a spread last argument, construction (new.target, then the arguments), V8's runtime functions
  ir.op('call_spread', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([callee, receiver, ...args], _, rt: Rt) => rt.call(callee, receiver, spread(args)) });
  ir.op('construct', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([ctor, newTarget, ...args], _, rt: Rt) => rt.construct(ctor, args, newTarget) });
  ir.op('construct_spread', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([ctor, newTarget, ...args], _, rt: Rt) => rt.construct(ctor, spread(args), newTarget) });
  ir.op('runtime', { args: '*', attrs: { target: 'str' }, effect: 'call', eval: (args, { target }) => RUNTIME_FUNCTIONS[target](args) });
});

export const Ign = tk
  .ir('ign')
  .use(tk.frag.edges, numeric, objects)
  // ---- constants
  .op('smi', { attrs: { value: 'int' }, constant: true, eval: (_, { value }) => value })
  .op('num', { attrs: { value: 'num' }, eval: (_, { value }) => value })
  .op('str', { attrs: { value: 'str' }, eval: (_, { value }) => value })
  .op('oddball', { attrs: { which: 'str' }, eval: (_, { which }) => ODDBALLS[which] })
  // ---- one value
  .op('is', { args: 1, attrs: { which: 'str' }, eval: ([a], { which }) => IS[which](a) })
  .op('to_boolean', { args: 1, eval: ([a]) => !!a })
  .op('not', { args: 1, eval: ([a]) => !a })
  .op('typeof', { args: 1, eval: ([a]) => typeof a })
  .op('ref_eq', { args: 2, eval: ([a, b]) => a === b })
  .op('throw_if_hole', { args: 1, attrs: { key: 'str' }, effect: 'call', result: false, eval: ([a], { key: name }) => {
    if (a === HOLE) throw new ReferenceError(`Cannot access '${name}' before initialization`);
  } })
  // ---- the global object
  .op('global_get', { attrs: { key: 'str', slot: 'int', inside_typeof: 'bool?' }, effect: 'read', eval: (_, { key: name, inside_typeof }, rt: Rt) => rt.globalGet(name, !!inside_typeof) })
  .op('global_set', { args: 1, attrs: { key: 'str', slot: 'int' }, effect: 'write', result: false, eval: ([v], { key: name }, rt: Rt) => rt.globalSet(name, v) })
  // ---- contexts: the objects that hold the variables closures share
  .op('context', { args: 1, eval: ([closure], _, rt: Rt) => rt.contextOf(closure) })
  .op('ctx_new', { args: 1, attrs: { slots: 'int', scope: 'str' }, effect: 'write', eval: ([parent], { slots }, rt: Rt) => rt.newContext(parent, slots) })
  .op('ctx_get', { args: 1, attrs: { slot: 'int', depth: 'int', immutable: 'bool?' }, effect: 'read', eval: ([c], { slot, depth }, rt: Rt) => rt.contextGet(c, depth, slot) })
  .op('ctx_set', { args: 2, attrs: { slot: 'int', depth: 'int' }, effect: 'write', result: false, eval: ([c, v], { slot, depth }, rt: Rt) => rt.contextSet(c, depth, slot, v) })
  .op('closure', { args: 1, attrs: { target: 'str', cell: 'int', flags: 'int' }, effect: 'write', eval: ([c], { target: fn }, rt: Rt) => rt.newClosure(fn, c) })
  // ---- objects
  .op('new_array', { attrs: { slot: 'int' }, effect: 'write', eval: () => [] })
  .op('get_named', { args: 1, attrs: { key: 'str', slot: 'int' }, effect: 'call', eval: ([o], { key: name }) => (o as any)[name] })
  .op('set_named', { args: 2, attrs: { key: 'str', slot: 'int' }, effect: 'call', result: false, eval: ([o, v], { key: name }, rt: Rt) => rt.set(o, name, v) })
  .op('get_keyed', { args: 2, attrs: { slot: 'int' }, effect: 'call', eval: ([o, k]) => (o as any)[k as any] })
  .op('set_keyed', { args: 3, attrs: { slot: 'int' }, effect: 'call', result: false, eval: ([o, k, v], _, rt: Rt) => rt.set(o, k, v) })
  // ---- calls: (callee, receiver, arguments…)
  .op('call', { args: '*', attrs: { slot: 'int' }, effect: 'call', eval: ([callee, receiver, ...args], _, rt: Rt) => rt.call(callee, receiver, args) })
  // ---- leaving a function by an exception
  .op('throw', { args: '*', terminator: true, control: ([v]) => {
    throw v;
  } });

export type IgnIR = typeof Ign;

/** an argument list whose last element is spread: the elements before it, then what iterating the last one gives */
const spread = (args: unknown[]): unknown[] => [...args.slice(0, -1), ...(args[args.length - 1] as Iterable<unknown>)];

/** an unmapped arguments object: the host's own (this module is strict code, so its `arguments` objects are unmapped) */
function unmappedArguments(): IArguments {
  return arguments;
}

/** the parameters of an IR function that are the declared parameters of its bytecode: after the closure and the
 * receiver, and before `argv` when it has one */
export const declaredParams = <T>(fn: { params: readonly T[]; meta: Record<string, unknown> }): T[] => fn.params.slice(2, fn.meta.argv ? -1 : undefined);
